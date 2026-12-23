// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {IKeyring} from "./interfaces/IKeyring.sol";

interface IOwnable {
    function owner() external view returns (address);
}

interface IOwnable2Step is IOwnable {
    function acceptOwnership() external;
}

/// @title Guard
/// @notice Owns other contracts, so that no single wallet key can.
///
/// A member approves an action with two signatures: one from its wallet, and one from the post-quantum key that wallet
/// committed to in the registry. Once `threshold` members have approved, the action waits `delay` seconds in public,
/// and then anyone can run it. Whoever breaks a wallet key, or steals a post-quantum key, holds half of a vote.
///
/// A member usually sends its vote itself, and that counts as the wallet's signature. Anyone else can carry it too,
/// because a wallet whose key has been broken can be drained of gas at any moment and its owner must still be able
/// to act.
///
/// The guard has no administrator and can't be upgraded. Its settings change the same way everything else does.
contract Guard {
    struct Call {
        address target;
        uint256 value;
        bytes data;
    }

    /// @param wallet The wallet's signature of the digest, ECDSA or ERC-1271. Not read if the member is the sender.
    /// @param key The post-quantum key's signature of the same digest.
    struct SignedBy {
        address member;
        bytes wallet;
        bytes key;
    }

    struct Proposal {
        address proposer;
        uint64 proposedAt;
        uint64 readyAt; // zero until enough members have approved
        uint64 executedAt;
        Call[] calls;
    }

    struct Approval {
        bytes32 commitment;
        uint256 term;
    }

    struct ProposalView {
        bytes32 id;
        address proposer;
        uint64 proposedAt;
        uint64 readyAt;
        uint64 executedAt;
        address[] approvedBy;
        bool skipsDelay;
        Call[] calls;
    }

    uint256 public constant MAX_MEMBERS = 16;
    uint256 public constant MAX_DELAY = 30 days;
    /// @notice How long an action can still be run once its delay is over.
    uint256 public constant EXECUTION_WINDOW = 14 days;

    bytes32 public constant VOTE_TYPEHASH =
        keccak256("Vote(bytes32 proposal,address member,bool approve,uint256 turn)");
    bytes32 public constant ADOPT_TYPEHASH = keccak256("Adopt(address target,address member,uint256 turn)");
    bytes32 private constant DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");

    IKeyring public immutable keyring;

    uint8 public threshold;
    uint32 public delay;
    /// @notice Goes up with every change of members, threshold or delay. An approval counts only in the term it was
    /// given in, so nothing is carried over from one set of rules to the next.
    uint256 public term;
    address[] private _members;
    mapping(address account => bool) public isMember;

    /// @notice Functions that skip the delay, such as a pause. They still need every approval.
    mapping(address target => mapping(bytes4 selector => bool)) public isInstant;

    bytes32[] private _ids;
    mapping(bytes32 id => Proposal) private _proposals;
    mapping(bytes32 id => mapping(address member => Approval)) private _approvalOf;
    /// @notice How often a member has signed about a subject: a proposal's id, or a contract to adopt. Every signature
    /// covers its turn, so none can be used twice, and voting again voids one that was never sent.
    mapping(bytes32 subject => mapping(address member => uint256)) public turnOf;

    address[] private _contracts;
    mapping(address target => bool) private _adopted;

    bool private transient _running;

    event Configured(address[] members, uint256 threshold, uint256 delay);
    event InstantSet(address indexed target, bytes4 indexed selector, bool instant);
    event Adopted(address indexed target);
    event Proposed(bytes32 indexed id, address indexed proposer);
    event Approved(bytes32 indexed id, address indexed member);
    event Withdrawn(bytes32 indexed id, address indexed member);
    event Executed(bytes32 indexed id);

    error NotAMember(address account);
    error BadWalletSignature();
    error BadKeySignature();
    error OnlyGuard();
    error BadThreshold();
    error BadDelay();
    error BadMember(address account);
    error KeyNotActive(address account);
    error TooFewActiveKeys();
    error NotAllowed();
    error NothingToDo();
    error UnknownProposal();
    error AlreadyProposed();
    error AlreadyExecuted();
    error AlreadyRunning();
    error NotApproved();
    error TooEarly(uint256 readyAt);
    error Expired();
    error CallFailed(uint256 index, bytes reason);
    error NotOwned(address target);

    modifier onlyGuard() {
        if (msg.sender != address(this)) revert OnlyGuard();
        _;
    }

    constructor(IKeyring keyring_, address[] memory members_, uint8 threshold_, uint32 delay_) {
        keyring = keyring_;
        _configure(members_, threshold_, delay_);
    }

    receive() external payable {}

    // ------------------------------------------------------------------ actions

    /// @notice Puts an action up for approval and approves it.
    /// @param salt Any value that makes the action new. The same calls with the same salt can only be proposed once.
    /// @param by The proposer's signatures of `voteDigest(proposalId(calls, salt), member, true)`.
    function propose(Call[] calldata calls, bytes32 salt, SignedBy calldata by) external returns (bytes32 id) {
        if (calls.length == 0) revert NothingToDo();
        id = proposalId(calls, salt);
        Proposal storage p = _proposals[id];
        if (p.proposedAt != 0) revert AlreadyProposed();
        p.proposer = by.member;
        p.proposedAt = uint64(block.timestamp);
        for (uint256 i; i < calls.length; ++i) {
            p.calls.push(calls[i]);
        }
        _ids.push(id);
        emit Proposed(id, by.member);
        _vote(id, true, by);
    }

    /// @notice Adds a member's approval. The delay starts when the last one needed arrives.
    function approve(bytes32 id, SignedBy calldata by) external {
        _vote(id, true, by);
    }

    /// @notice Takes a member's approval back. If too few are left the action stops, and its delay starts over once it
    /// is approved again.
    function withdraw(bytes32 id, SignedBy calldata by) external {
        _vote(id, false, by);
    }

    /// @notice Runs an approved action, whoever asks. Either every call goes through or none does.
    function execute(bytes32 id) external {
        if (_running) revert AlreadyRunning();
        Proposal storage p = _proposals[id];
        if (p.proposedAt == 0) revert UnknownProposal();
        if (p.executedAt != 0) revert AlreadyExecuted();
        uint256 readyAt = p.readyAt;
        if (readyAt == 0 || _approvals(id) < threshold) revert NotApproved();
        if (block.timestamp < readyAt && !_skipsDelay(p.calls)) revert TooEarly(readyAt);
        if (block.timestamp > readyAt + EXECUTION_WINDOW) revert Expired();

        p.executedAt = uint64(block.timestamp);
        _running = true;
        for (uint256 i; i < p.calls.length; ++i) {
            Call memory c = p.calls[i];
            (bool ok, bytes memory reason) = c.target.call{value: c.value}(c.data);
            if (!ok) revert CallFailed(i, reason);
        }
        _running = false;
        emit Executed(id);
    }

    function _vote(bytes32 id, bool approving, SignedBy calldata by) private {
        Proposal storage p = _proposals[id];
        if (p.proposedAt == 0) revert UnknownProposal();
        if (p.executedAt != 0) revert AlreadyExecuted();
        _useSignatures(id, voteDigest(id, by.member, approving), by);

        bool wasApproved = p.readyAt != 0 && _approvals(id) >= threshold;
        if (approving) _approvalOf[id][by.member] = Approval(keyring.commitmentOf(by.member), term);
        else delete _approvalOf[id][by.member];
        bool isApproved = _approvals(id) >= threshold;

        if (isApproved && !wasApproved) p.readyAt = uint64(block.timestamp + delay);
        if (!isApproved) p.readyAt = 0;

        if (approving) emit Approved(id, by.member);
        else emit Withdrawn(id, by.member);
    }

    function _useSignatures(bytes32 subject, bytes32 digest, SignedBy calldata by) private {
        if (!isMember[by.member]) revert NotAMember(by.member);
        if (msg.sender != by.member && !_walletSigned(by.member, digest, by.wallet)) revert BadWalletSignature();
        if (!keyring.isSignedBy(by.member, digest, by.key)) revert BadKeySignature();
        ++turnOf[subject][by.member];
    }

    /// @dev Plain signatures count even if the wallet has code. Otherwise whoever broke its key could plant code there
    /// with EIP-7702 that refuses every signature, and shut the owner out.
    function _walletSigned(address member, bytes32 digest, bytes calldata signature) private view returns (bool) {
        (address signer, ECDSA.RecoverError problem,) = ECDSA.tryRecover(digest, signature);
        if (problem == ECDSA.RecoverError.NoError && signer == member) return true;
        return SignatureChecker.isValidERC1271SignatureNow(member, digest, signature);
    }

    function _approvals(bytes32 id) private view returns (uint256 count) {
        for (uint256 i; i < _members.length; ++i) {
            if (_stands(id, _members[i])) ++count;
        }
    }

    /// @dev An approval stands while the rules and the member's key are the ones it was given under.
    function _stands(bytes32 id, address member) private view returns (bool) {
        Approval storage a = _approvalOf[id][member];
        return a.commitment != 0 && a.term == term && a.commitment == keyring.commitmentOf(member);
    }

    function _skipsDelay(Call[] storage calls) private view returns (bool) {
        for (uint256 i; i < calls.length; ++i) {
            bytes storage data = calls[i].data;
            if (data.length < 4) return false;
            bytes4 selector = bytes4(bytes.concat(data[0], data[1], data[2], data[3]));
            if (!isInstant[calls[i].target][selector]) return false;
        }
        return true;
    }

    // ------------------------------------------------------------------ contracts under guard

    /// @notice Finishes a handover: accepts the ownership if the contract asks for that, and lists the contract.
    /// @param by One member's signatures of `adoptDigest(target, member)`.
    function adopt(address target, SignedBy calldata by) external {
        _useSignatures(_subject(target), adoptDigest(target, by.member), by);
        if (IOwnable(target).owner() != address(this)) {
            IOwnable2Step(target).acceptOwnership();
            if (IOwnable(target).owner() != address(this)) revert NotOwned(target);
        }
        if (!_adopted[target]) {
            _adopted[target] = true;
            _contracts.push(target);
            emit Adopted(target);
        }
    }

    // ------------------------------------------------------------------ settings, changed only by an action

    /// @notice Replaces the members, the threshold and the delay. Voids every approval that has not been used.
    function configure(address[] calldata members_, uint8 threshold_, uint32 delay_) external onlyGuard {
        _configure(members_, threshold_, delay_);
    }

    /// @notice Lets a function of a guarded contract run without the delay, or stops that. The guard's own settings
    /// always wait.
    function setInstant(address target, bytes4 selector, bool instant) external onlyGuard {
        if (target == address(this)) revert NotAllowed();
        isInstant[target][selector] = instant;
        emit InstantSet(target, selector, instant);
    }

    function _configure(address[] memory members_, uint8 threshold_, uint32 delay_) private {
        if (delay_ > MAX_DELAY) revert BadDelay();
        if (threshold_ == 0 || threshold_ > members_.length || members_.length > MAX_MEMBERS) revert BadThreshold();

        address[] memory old = _members;
        for (uint256 i; i < old.length; ++i) {
            isMember[old[i]] = false;
        }

        uint256 active;
        for (uint256 i; i < members_.length; ++i) {
            address member = members_[i];
            if (member == address(0) || member == address(this) || isMember[member]) revert BadMember(member);
            isMember[member] = true;
            if (keyring.isActive(member)) ++active;
            // somebody who is already in may be between two keys, a newcomer may not
            else if (!_contains(old, member)) revert KeyNotActive(member);
        }
        if (active < threshold_) revert TooFewActiveKeys();

        ++term;
        _members = members_;
        threshold = threshold_;
        delay = delay_;
        emit Configured(members_, threshold_, delay_);
    }

    function _contains(address[] memory list, address account) private pure returns (bool) {
        for (uint256 i; i < list.length; ++i) {
            if (list[i] == account) return true;
        }
        return false;
    }

    // ------------------------------------------------------------------ reads

    function members() external view returns (address[] memory) {
        return _members;
    }

    /// @notice Contracts that were handed over here. One that has since left still shows: check its owner.
    function contracts() external view returns (address[] memory) {
        return _contracts;
    }

    function proposalCount() external view returns (uint256) {
        return _ids.length;
    }

    /// @notice Up to `count` proposals, newest first, skipping the first `skip`.
    function proposals(uint256 skip, uint256 count) external view returns (ProposalView[] memory page) {
        uint256 total = _ids.length;
        uint256 left = skip < total ? total - skip : 0;
        page = new ProposalView[](count < left ? count : left);
        for (uint256 i; i < page.length; ++i) {
            page[i] = proposal(_ids[left - 1 - i]);
        }
    }

    /// @notice One proposal as it stands now. `readyAt` is zero unless it has every approval it needs.
    function proposal(bytes32 id) public view returns (ProposalView memory) {
        Proposal storage p = _proposals[id];
        if (p.proposedAt == 0) revert UnknownProposal();
        address[] memory approvedBy = new address[](_approvals(id));
        uint256 n;
        for (uint256 i; i < _members.length; ++i) {
            if (_stands(id, _members[i])) approvedBy[n++] = _members[i];
        }
        return ProposalView({
            id: id,
            proposer: p.proposer,
            proposedAt: p.proposedAt,
            readyAt: p.executedAt != 0 || n >= threshold ? p.readyAt : 0,
            executedAt: p.executedAt,
            approvedBy: approvedBy,
            skipsDelay: _skipsDelay(p.calls),
            calls: p.calls
        });
    }

    function proposalId(Call[] calldata calls, bytes32 salt) public pure returns (bytes32) {
        return keccak256(abi.encode(calls, salt));
    }

    /// @notice What a member signs, twice, for its next vote on a proposal.
    function voteDigest(bytes32 id, address member, bool approving) public view returns (bytes32) {
        return _digest(keccak256(abi.encode(VOTE_TYPEHASH, id, member, approving, turnOf[id][member])));
    }

    /// @notice What a member signs, twice, to take a contract under guard.
    function adoptDigest(address target, address member) public view returns (bytes32) {
        return _digest(keccak256(abi.encode(ADOPT_TYPEHASH, target, member, turnOf[_subject(target)][member])));
    }

    function _digest(bytes32 structHash) private view returns (bytes32) {
        bytes32 domain = keccak256(
            abi.encode(DOMAIN_TYPEHASH, keccak256("Counterseal Guard"), keccak256("1"), block.chainid, address(this))
        );
        return keccak256(abi.encodePacked("\x19\x01", domain, structHash));
    }

    function _subject(address target) private pure returns (bytes32) {
        return bytes32(uint256(uint160(target)));
    }

    // ------------------------------------------------------------------ receiving tokens

    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC721Received.selector;
    }

    function onERC1155Received(address, address, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC1155Received.selector;
    }

    function onERC1155BatchReceived(address, address, uint256[] calldata, uint256[] calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        return this.onERC1155BatchReceived.selector;
    }

    function supportsInterface(bytes4 id) external pure returns (bool) {
        return id == 0x01ffc9a7 || id == 0x4e2312e0; // ERC-165, ERC-1155 receiver
    }
}
