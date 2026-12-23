// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import {ProxyAdmin} from "@openzeppelin/contracts/proxy/transparent/ProxyAdmin.sol";
import {
    ITransparentUpgradeableProxy,
    TransparentUpgradeableProxy
} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
import {ERC1967Utils} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Utils.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Guard} from "../src/Guard.sol";
import {Practice} from "../src/Practice.sol";
import {MockKeyring} from "./mocks/MockKeyring.sol";

contract Token is ERC20, Ownable {
    constructor(address owner_) ERC20("Token", "TKN") Ownable(owner_) {}

    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }
}

contract Roles is AccessControl {
    uint256 public fee;
    bytes32 public constant FEE_ROLE = keccak256("FEE");

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function setFee(uint256 fee_) external onlyRole(FEE_ROLE) {
        fee = fee_;
    }
}

contract V1 {
    function version() external pure virtual returns (uint256) {
        return 1;
    }
}

contract V2 is V1 {
    function version() external pure override returns (uint256) {
        return 2;
    }
}

contract Nft is ERC721("Nft", "NFT") {
    function mint(address to) external {
        _safeMint(to, 1);
    }
}

contract Multi is ERC1155("") {
    function mint(address to) external {
        _mint(to, 1, 5, "");
        uint256[] memory ids = new uint256[](1);
        uint256[] memory amounts = new uint256[](1);
        (ids[0], amounts[0]) = (2, 7);
        _mintBatch(to, ids, amounts, "");
    }
}

contract ContractWallet {
    address immutable signer;

    constructor(address signer_) {
        signer = signer_;
    }

    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        return ECDSA.recover(hash, signature) == signer ? this.isValidSignature.selector : bytes4(0);
    }
}

contract KeepsItsOwner {
    address public owner = msg.sender;

    function acceptOwnership() external {}
}

contract RefusesEverySignature {
    function isValidSignature(bytes32, bytes calldata) external pure returns (bytes4) {
        return 0xffffffff;
    }
}

/// @dev Called by an action, and uses the moment to run that action or another one.
contract Meddler {
    Guard guard;
    bytes32 id;
    uint256 public calls;
    bytes public answer;

    function aim(Guard guard_, bytes32 id_) external {
        (guard, id) = (guard_, id_);
    }

    function poke() external {
        ++calls;
        try guard.execute(id) {}
        catch (bytes memory reason) {
            answer = reason;
        }
    }
}

contract GuardTest is Test {
    uint32 constant DELAY = 2 days;

    MockKeyring keyring;
    address ann;
    address bob;
    address cem;
    address eve;
    mapping(address => uint256) walletKeyOf;
    mapping(address => uint256) keyOf;
    uint256 salts;

    function setUp() public {
        vm.warp(1_800_000_000);
        keyring = new MockKeyring();
        ann = _person("ann", 1);
        bob = _person("bob", 2);
        cem = _person("cem", 3);
        eve = _person("eve", 4);
    }

    // ---------------------------------------------------------------- helpers

    function _person(string memory name, uint256 key) internal returns (address account) {
        uint256 walletKey;
        (account, walletKey) = makeAddrAndKey(name);
        walletKeyOf[account] = walletKey;
        _giveKey(account, key);
    }

    function _giveKey(address account, uint256 key) internal {
        keyOf[account] = key;
        keyring.commitAndActivate(account, key);
    }

    function _list(address a) internal pure returns (address[] memory l) {
        l = new address[](1);
        l[0] = a;
    }

    function _list(address a, address b) internal pure returns (address[] memory l) {
        l = new address[](2);
        (l[0], l[1]) = (a, b);
    }

    function _list(address a, address b, address c) internal pure returns (address[] memory l) {
        l = new address[](3);
        (l[0], l[1], l[2]) = (a, b, c);
    }

    function _solo() internal returns (Guard) {
        return new Guard(keyring, _list(ann), 1, DELAY);
    }

    function _twoOfThree() internal returns (Guard) {
        return new Guard(keyring, _list(ann, bob, cem), 2, DELAY);
    }

    function _call(address target, bytes memory data) internal pure returns (Guard.Call[] memory calls) {
        calls = new Guard.Call[](1);
        calls[0] = Guard.Call(target, 0, data);
    }

    function _by(address member, bytes32 digest) internal view returns (Guard.SignedBy memory) {
        return Guard.SignedBy(member, "", keyring.sign(keyOf[member], digest));
    }

    /// @dev Both halves, for somebody else to send.
    function _signed(address member, bytes32 digest) internal view returns (Guard.SignedBy memory by) {
        by = _by(member, digest);
        by.wallet = _sign(walletKeyOf[member], digest);
    }

    function _sign(uint256 walletKey, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(walletKey, digest);
        return abi.encodePacked(r, s, v);
    }

    function _propose(Guard guard, address member, Guard.Call[] memory calls) internal returns (bytes32 id) {
        bytes32 salt = bytes32(++salts);
        id = guard.proposalId(calls, salt);
        Guard.SignedBy memory by = _by(member, guard.voteDigest(id, member, true));
        vm.prank(member);
        guard.propose(calls, salt, by);
    }

    function _approve(Guard guard, bytes32 id, address member) internal {
        Guard.SignedBy memory by = _by(member, guard.voteDigest(id, member, true));
        vm.prank(member);
        guard.approve(id, by);
    }

    function _withdraw(Guard guard, bytes32 id, address member) internal {
        Guard.SignedBy memory by = _by(member, guard.voteDigest(id, member, false));
        vm.prank(member);
        guard.withdraw(id, by);
    }

    function _runRevert(Guard guard, bytes32 id, bytes memory reason) internal {
        vm.expectRevert(reason);
        guard.execute(id);
    }

    function _runRevert(Guard guard, bytes32 id, bytes4 reason) internal {
        _runRevert(guard, id, abi.encodeWithSelector(reason));
    }

    function _tooEarly(uint256 readyAt) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(Guard.TooEarly.selector, readyAt);
    }

    function _adopt(Guard guard, address member, address target) internal {
        Guard.SignedBy memory by = _by(member, guard.adoptDigest(target, member));
        vm.prank(member);
        guard.adopt(target, by);
    }

    function _guarded(Guard guard) internal returns (Practice practice) {
        practice = new Practice(ann);
        vm.prank(ann);
        practice.transferOwnership(address(guard));
        _adopt(guard, ann, address(practice));
    }

    function _notice(Practice practice, string memory text) internal pure returns (Guard.Call[] memory) {
        return _call(address(practice), abi.encodeCall(Practice.setNotice, (text)));
    }

    function _configure(Guard guard, address[] memory members, uint8 threshold, uint32 delay)
        internal
        pure
        returns (Guard.Call[] memory)
    {
        return _call(address(guard), abi.encodeCall(Guard.configure, (members, threshold, delay)));
    }

    // ---------------------------------------------------------------- creating one

    function test_startsWithItsSettings() public {
        Guard guard = _twoOfThree();
        assertEq(guard.members(), _list(ann, bob, cem));
        assertEq(guard.threshold(), 2);
        assertEq(guard.delay(), DELAY);
        assertTrue(guard.isMember(bob));
        assertFalse(guard.isMember(eve));
    }

    function test_refusesBadSettings() public {
        vm.expectRevert(Guard.BadThreshold.selector);
        new Guard(keyring, _list(ann), 0, DELAY);
        vm.expectRevert(Guard.BadThreshold.selector);
        new Guard(keyring, _list(ann), 2, DELAY);
        vm.expectRevert(Guard.BadThreshold.selector);
        new Guard(keyring, new address[](0), 1, DELAY);
        vm.expectRevert(Guard.BadThreshold.selector);
        new Guard(keyring, new address[](17), 1, DELAY);
        vm.expectRevert(Guard.BadDelay.selector);
        new Guard(keyring, _list(ann), 1, 30 days + 1);
        vm.expectRevert(abi.encodeWithSelector(Guard.BadMember.selector, address(0)));
        new Guard(keyring, _list(ann, address(0)), 1, DELAY);
        vm.expectRevert(abi.encodeWithSelector(Guard.BadMember.selector, ann));
        new Guard(keyring, _list(ann, ann), 1, DELAY);
    }

    function test_refusesAMemberWhoseKeyNeverSigned() public {
        address dan = makeAddr("dan");
        vm.expectRevert(abi.encodeWithSelector(Guard.KeyNotActive.selector, dan));
        new Guard(keyring, _list(ann, dan), 1, DELAY);

        keyring.commit(dan, 9); // registered, but nobody has shown that the key works
        vm.expectRevert(abi.encodeWithSelector(Guard.KeyNotActive.selector, dan));
        new Guard(keyring, _list(ann, dan), 1, DELAY);
    }

    // ---------------------------------------------------------------- both signatures

    function test_walletAloneCantPropose() public {
        Guard guard = _solo();
        Guard.Call[] memory calls = _call(address(1), "");
        bytes32 digest = guard.voteDigest(guard.proposalId(calls, 0), ann, true);
        Guard.SignedBy memory by = Guard.SignedBy(ann, _sign(walletKeyOf[ann], digest), "");
        vm.startPrank(ann);
        vm.expectRevert(Guard.BadKeySignature.selector);
        guard.propose(calls, 0, by);
        by.key = keyring.sign(keyOf[eve], digest);
        vm.expectRevert(Guard.BadKeySignature.selector);
        guard.propose(calls, 0, by);
        vm.stopPrank();
    }

    function test_keyAloneCantPropose() public {
        Guard guard = _solo();
        Guard.Call[] memory calls = _call(address(1), "");
        bytes32 digest = guard.voteDigest(guard.proposalId(calls, 0), ann, true);
        Guard.SignedBy memory by = _by(ann, digest);
        vm.startPrank(eve);
        vm.expectRevert(Guard.BadWalletSignature.selector);
        guard.propose(calls, 0, by);
        by.wallet = _sign(walletKeyOf[eve], digest);
        vm.expectRevert(Guard.BadWalletSignature.selector);
        guard.propose(calls, 0, by);
        by = _signed(eve, guard.voteDigest(guard.proposalId(calls, 0), eve, true));
        vm.expectRevert(abi.encodeWithSelector(Guard.NotAMember.selector, eve));
        guard.propose(calls, 0, by);
        vm.stopPrank();
    }

    function test_anyoneCanCarryAVoteWithBothSignatures() public {
        Guard guard = _twoOfThree();
        Practice practice = _guarded(guard);
        Guard.Call[] memory calls = _notice(practice, "carried");
        bytes32 id = guard.proposalId(calls, 0);
        Guard.SignedBy memory by = _signed(ann, guard.voteDigest(id, ann, true));
        vm.prank(eve);
        guard.propose(calls, 0, by);
        assertEq(guard.proposal(id).proposer, ann);

        by = _signed(bob, guard.voteDigest(id, bob, true));
        vm.prank(eve);
        guard.approve(id, by);
        by = _signed(bob, guard.voteDigest(id, bob, false));
        vm.prank(eve);
        guard.withdraw(id, by);
        assertEq(guard.proposal(id).approvedBy, _list(ann));
        by = _signed(bob, guard.voteDigest(id, bob, true));
        vm.prank(eve);
        guard.approve(id, by);
        skip(DELAY);
        vm.prank(eve);
        guard.execute(id);
        assertEq(practice.notice(), "carried");
    }

    function test_codePlantedOnABrokenWalletDoesntShutItsOwnerOut() public {
        Guard guard = _solo();
        vm.etch(ann, address(new RefusesEverySignature()).code);
        Guard.Call[] memory calls = _call(address(1), "");
        Guard.SignedBy memory by = _signed(ann, guard.voteDigest(guard.proposalId(calls, 0), ann, true));
        vm.prank(eve);
        guard.propose(calls, 0, by);
        assertEq(guard.proposalCount(), 1);
    }

    function test_contractWalletsSignTheirOwnWay() public {
        address safe = address(new ContractWallet(bob));
        _giveKey(safe, 9);
        Guard guard = new Guard(keyring, _list(safe), 1, DELAY);
        Guard.Call[] memory calls = _call(address(1), "");
        bytes32 digest = guard.voteDigest(guard.proposalId(calls, 0), safe, true);
        Guard.SignedBy memory by = Guard.SignedBy(safe, _sign(walletKeyOf[eve], digest), keyring.sign(9, digest));
        vm.expectRevert(Guard.BadWalletSignature.selector);
        guard.propose(calls, 0, by);
        by.wallet = _sign(walletKeyOf[bob], digest);
        guard.propose(calls, 0, by);
        assertEq(guard.proposalCount(), 1);
    }

    function test_oneMembersSignaturesDontCountForAnother() public {
        Guard guard = _twoOfThree();
        bytes32 id = _propose(guard, ann, _call(address(1), ""));
        Guard.SignedBy memory by = _signed(cem, guard.voteDigest(id, cem, true));
        by.member = bob;
        vm.prank(bob);
        vm.expectRevert(Guard.BadKeySignature.selector);
        guard.approve(id, by);
        vm.expectRevert(Guard.BadWalletSignature.selector);
        guard.approve(id, by);
    }

    function test_signatureIsBoundToGuardChainProposalAndDirection() public {
        Guard guard = _solo();
        Guard twin = _solo();
        bytes32 id = _propose(guard, ann, _call(address(1), "a"));
        bytes32 other = _propose(guard, ann, _call(address(1), "b"));

        Guard.SignedBy memory by = _signed(ann, guard.voteDigest(id, ann, true));
        vm.startPrank(ann);
        vm.expectRevert(Guard.BadKeySignature.selector);
        guard.approve(other, by);
        vm.expectRevert(Guard.BadKeySignature.selector);
        guard.withdraw(id, by);
        vm.expectRevert(Guard.UnknownProposal.selector);
        twin.approve(id, by);
        vm.chainId(999);
        vm.expectRevert(Guard.BadKeySignature.selector);
        guard.approve(id, by);
        vm.stopPrank();
        vm.expectRevert(Guard.BadWalletSignature.selector);
        guard.approve(id, by);

        assertTrue(guard.voteDigest(id, ann, true) != twin.voteDigest(id, ann, true));
    }

    function test_aVoteCantBeSentTwice() public {
        Guard guard = _solo();
        Guard.Call[] memory calls = _call(address(1), "");
        bytes32 id = guard.proposalId(calls, 0);
        Guard.SignedBy memory by = _signed(ann, guard.voteDigest(id, ann, true));
        guard.propose(calls, 0, by);
        _withdraw(guard, id, ann);

        vm.expectRevert(Guard.BadWalletSignature.selector); // somebody repeats what they saw on chain
        guard.approve(id, by);
        vm.prank(ann); // and so does a thief who has the wallet
        vm.expectRevert(Guard.BadKeySignature.selector);
        guard.approve(id, by);
        vm.prank(ann);
        vm.expectRevert(Guard.AlreadyProposed.selector);
        guard.propose(calls, 0, by);
    }

    function test_votingAgainVoidsASignatureThatWasNeverSent() public {
        Guard guard = _twoOfThree();
        bytes32 id = _propose(guard, ann, _call(address(1), ""));
        Guard.SignedBy memory unsent = _signed(bob, guard.voteDigest(id, bob, true));
        _withdraw(guard, id, bob);
        vm.expectRevert(Guard.BadWalletSignature.selector);
        guard.approve(id, unsent);
    }

    // ---------------------------------------------------------------- waiting and running

    function test_soloActionWaitsThenAnyoneRunsIt() public {
        Guard guard = _solo();
        Practice practice = _guarded(guard);
        bytes32 id = _propose(guard, ann, _notice(practice, "hello"));
        uint256 readyAt = block.timestamp + DELAY;

        vm.warp(readyAt - 1);
        vm.prank(ann);
        _runRevert(guard, id, _tooEarly(readyAt));
        vm.warp(readyAt);
        vm.prank(eve);
        guard.execute(id);
        assertEq(practice.notice(), "hello");
        _runRevert(guard, id, Guard.AlreadyExecuted.selector);

        Guard.SignedBy memory late = _by(ann, guard.voteDigest(id, ann, true));
        vm.expectRevert(Guard.AlreadyExecuted.selector);
        vm.prank(ann);
        guard.approve(id, late);
    }

    function test_actionExpires() public {
        Guard guard = _solo();
        Practice practice = _guarded(guard);
        bytes32 id = _propose(guard, ann, _notice(practice, "hello"));
        vm.warp(block.timestamp + DELAY + 14 days);
        uint256 last = vm.snapshotState();
        guard.execute(id);
        vm.revertToState(last);
        vm.warp(block.timestamp + 1);
        _runRevert(guard, id, Guard.Expired.selector);
    }

    function test_unknownActionIsRefused() public {
        Guard guard = _solo();
        _runRevert(guard, bytes32(uint256(5)), Guard.UnknownProposal.selector);
    }

    function test_delayStartsWithTheLastApprovalNeeded() public {
        Guard guard = _twoOfThree();
        Practice practice = _guarded(guard);
        bytes32 id = _propose(guard, ann, _notice(practice, "hello"));
        assertEq(guard.proposal(id).readyAt, 0);

        skip(10 days);
        _runRevert(guard, id, Guard.NotApproved.selector);
        _approve(guard, id, bob);
        uint256 readyAt = block.timestamp + DELAY;
        assertEq(guard.proposal(id).readyAt, readyAt);

        skip(1 days);
        _approve(guard, id, cem); // one more than needed changes nothing
        assertEq(guard.proposal(id).readyAt, readyAt);
        assertEq(guard.proposal(id).approvedBy, _list(ann, bob, cem));
        _withdraw(guard, id, cem);
        assertEq(guard.proposal(id).readyAt, readyAt);
        vm.warp(readyAt);
        guard.execute(id);
        assertEq(practice.notice(), "hello");
    }

    function test_approvingTwiceCountsOnce() public {
        Guard guard = _twoOfThree();
        bytes32 id = _propose(guard, ann, _call(address(1), ""));
        _approve(guard, id, ann);
        assertEq(guard.proposal(id).approvedBy, _list(ann));
        assertEq(guard.proposal(id).readyAt, 0);
    }

    function test_withdrawingStopsItAndTheDelayStartsOver() public {
        Guard guard = _twoOfThree();
        bytes32 id = _propose(guard, ann, _call(address(1), ""));
        _approve(guard, id, bob);
        skip(DELAY);
        _withdraw(guard, id, bob);
        _runRevert(guard, id, Guard.NotApproved.selector);

        _approve(guard, id, cem);
        assertEq(guard.proposal(id).readyAt, block.timestamp + DELAY);
        _runRevert(guard, id, _tooEarly(block.timestamp + DELAY));
    }

    // ---------------------------------------------------------------- keys and members that change

    function test_aNewKeyVoidsWhatTheOldOneApproved() public {
        Guard guard = _twoOfThree();
        bytes32 id = _propose(guard, ann, _call(address(1), ""));
        _approve(guard, id, bob);
        skip(DELAY);

        keyring.commit(bob, 22); // rotated in the registry, not active yet
        assertEq(guard.proposal(id).approvedBy, _list(ann));
        assertEq(guard.proposal(id).readyAt, 0);
        _runRevert(guard, id, Guard.NotApproved.selector);
        Guard.SignedBy memory withOldKey = _by(bob, guard.voteDigest(id, bob, true));
        vm.expectRevert(Guard.BadKeySignature.selector);
        vm.prank(bob);
        guard.approve(id, withOldKey);

        _giveKey(bob, 22);
        _approve(guard, id, bob);
        assertEq(guard.proposal(id).readyAt, block.timestamp + DELAY);
    }

    function test_newSettingsVoidEveryOpenApproval() public {
        Guard guard = _twoOfThree();
        bytes32 id = _propose(guard, ann, _call(address(1), ""));
        _approve(guard, id, bob);
        bytes32 change = _propose(guard, ann, _configure(guard, _list(ann, cem), 2, DELAY));
        _approve(guard, change, cem);
        skip(DELAY);
        guard.execute(change);

        assertEq(guard.members(), _list(ann, cem));
        assertEq(guard.proposal(id).approvedBy.length, 0);
        _runRevert(guard, id, Guard.NotApproved.selector);
        Guard.SignedBy memory by = _by(bob, guard.voteDigest(id, bob, true));
        vm.expectRevert(abi.encodeWithSelector(Guard.NotAMember.selector, bob));
        vm.prank(bob);
        guard.approve(id, by);

        _approve(guard, id, ann);
        _runRevert(guard, id, Guard.NotApproved.selector);
        _approve(guard, id, cem);
        _runRevert(guard, id, _tooEarly(block.timestamp + DELAY));
    }

    function test_aReturningMembersOldApprovalStaysVoid() public {
        Guard guard = new Guard(keyring, _list(ann, bob), 1, 1 days);
        bytes32 id = _propose(guard, bob, _call(address(1), ""));
        bytes32 out = _propose(guard, ann, _configure(guard, _list(ann), 1, 1 days));
        skip(1 days);
        guard.execute(out);
        bytes32 back = _propose(guard, ann, _configure(guard, _list(ann, bob), 1, 1 days));
        skip(1 days);
        guard.execute(back);
        _runRevert(guard, id, Guard.NotApproved.selector);
    }

    function test_loweredThresholdNeedsAFreshVoteAndAFullDelay() public {
        Guard guard = new Guard(keyring, _list(ann, bob), 2, DELAY);
        bytes32 id = _propose(guard, ann, _call(address(1), ""));
        bytes32 change = _propose(guard, ann, _configure(guard, _list(ann, bob), 1, DELAY));
        _approve(guard, change, bob);
        skip(DELAY);
        guard.execute(change);

        _runRevert(guard, id, Guard.NotApproved.selector);
        _approve(guard, id, ann);
        assertEq(guard.proposal(id).readyAt, block.timestamp + DELAY);
    }

    function test_membersCantBeLeftWithoutEnoughWorkingKeys() public {
        Guard guard = _twoOfThree();
        bytes32 change = _propose(guard, ann, _configure(guard, _list(ann, cem), 2, DELAY));
        _approve(guard, change, bob);
        skip(DELAY);
        keyring.commit(cem, 33);
        _runRevert(
            guard,
            change,
            abi.encodeWithSelector(
                Guard.CallFailed.selector, 0, abi.encodeWithSelector(Guard.TooFewActiveKeys.selector)
            )
        );
    }

    function test_someoneBetweenTwoKeysDoesntBlockAChange() public {
        Guard guard = _twoOfThree();
        keyring.commit(cem, 33);
        bytes32 change = _propose(guard, ann, _configure(guard, _list(ann, bob, cem), 1, 1 days));
        _approve(guard, change, bob);
        skip(DELAY);
        guard.execute(change);
        assertEq(guard.threshold(), 1);
        assertEq(guard.delay(), 1 days);
    }

    function test_onlyTheGuardChangesItself() public {
        Guard guard = _solo();
        vm.startPrank(ann);
        vm.expectRevert(Guard.OnlyGuard.selector);
        guard.configure(_list(eve), 1, 0);
        vm.expectRevert(Guard.OnlyGuard.selector);
        guard.setInstant(address(1), 0x12345678, true);
        vm.stopPrank();
    }

    // ---------------------------------------------------------------- functions that skip the delay

    function _setPauseInstant(Guard guard, Practice practice, bool instant) internal {
        bytes32 id = _propose(
            guard,
            ann,
            _call(
                address(guard), abi.encodeCall(Guard.setInstant, (address(practice), Practice.pause.selector, instant))
            )
        );
        _approve(guard, id, bob);
        skip(DELAY);
        guard.execute(id);
    }

    function test_instantFunctionStillNeedsEveryApproval() public {
        Guard guard = _twoOfThree();
        Practice practice = _guarded(guard);
        _setPauseInstant(guard, practice, true);

        bytes32 id = _propose(guard, ann, _call(address(practice), abi.encodeCall(Practice.pause, ())));
        assertTrue(guard.proposal(id).skipsDelay);
        _runRevert(guard, id, Guard.NotApproved.selector);
        _approve(guard, id, cem);
        guard.execute(id);
        assertTrue(practice.paused());

        _setPauseInstant(guard, practice, false);
        id = _propose(guard, ann, _call(address(practice), abi.encodeCall(Practice.pause, ())));
        _approve(guard, id, cem);
        _runRevert(guard, id, _tooEarly(block.timestamp + DELAY));
    }

    function test_oneSlowCallMakesTheWholeBatchWait() public {
        Guard guard = _twoOfThree();
        Practice practice = _guarded(guard);
        _setPauseInstant(guard, practice, true);
        Guard.Call[] memory calls = new Guard.Call[](2);
        calls[0] = Guard.Call(address(practice), 0, abi.encodeCall(Practice.pause, ()));
        calls[1] = Guard.Call(address(practice), 0, abi.encodeCall(Ownable.transferOwnership, (eve)));
        bytes32 id = _propose(guard, ann, calls);
        _approve(guard, id, bob);
        _runRevert(guard, id, _tooEarly(block.timestamp + DELAY));
    }

    function test_shortCalldataIsNeverInstant() public {
        Guard guard = _solo();
        bytes32 allow = _propose(
            guard, ann, _call(address(guard), abi.encodeCall(Guard.setInstant, (eve, bytes4(0x8456cb00), true)))
        );
        skip(DELAY);
        guard.execute(allow);
        bytes32 id = _propose(guard, ann, _call(eve, hex"8456cb"));
        assertFalse(guard.proposal(id).skipsDelay);
    }

    function test_theGuardsOwnSettingsAlwaysWait() public {
        Guard guard = _solo();
        bytes32 id = _propose(
            guard,
            ann,
            _call(address(guard), abi.encodeCall(Guard.setInstant, (address(guard), Guard.configure.selector, true)))
        );
        skip(DELAY);
        _runRevert(
            guard,
            id,
            abi.encodeWithSelector(Guard.CallFailed.selector, 0, abi.encodeWithSelector(Guard.NotAllowed.selector))
        );
    }

    // ---------------------------------------------------------------- calls

    function test_batchIsAllOrNothing() public {
        Guard guard = _solo();
        Practice practice = _guarded(guard);
        Token token = new Token(ann); // not owned by the guard, so the second call fails
        Guard.Call[] memory calls = new Guard.Call[](2);
        calls[0] = Guard.Call(address(practice), 0, abi.encodeCall(Practice.setNotice, ("first")));
        calls[1] = Guard.Call(address(token), 0, abi.encodeCall(Token.mint, (ann, 1)));
        bytes32 id = _propose(guard, ann, calls);
        skip(DELAY);
        _runRevert(
            guard,
            id,
            abi.encodeWithSelector(
                Guard.CallFailed.selector,
                1,
                abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(guard))
            )
        );
        assertEq(practice.notice(), "");

        vm.prank(ann);
        token.transferOwnership(address(guard));
        guard.execute(id); // the action was still open
        assertEq(practice.notice(), "first");
        assertEq(token.balanceOf(ann), 1);
    }

    function test_holdsAndSendsCoins() public {
        Guard guard = _solo();
        vm.deal(address(this), 3 ether);
        (bool sent,) = address(guard).call{value: 3 ether}("");
        assertTrue(sent);
        Guard.Call[] memory calls = new Guard.Call[](1);
        calls[0] = Guard.Call(eve, 2 ether, "");
        bytes32 id = _propose(guard, ann, calls);
        skip(DELAY);
        guard.execute(id);
        assertEq(eve.balance, 2 ether);
        assertEq(address(guard).balance, 1 ether);
    }

    function test_holdsTokens() public {
        Guard guard = _solo();
        Nft nft = new Nft();
        nft.mint(address(guard));
        Multi multi = new Multi();
        multi.mint(address(guard));
        assertEq(nft.ownerOf(1), address(guard));
        assertEq(multi.balanceOf(address(guard), 2), 7);
        assertTrue(guard.supportsInterface(0x4e2312e0));
        assertFalse(guard.supportsInterface(0xffffffff));
    }

    function test_nothingRunsInsideARunningAction() public {
        Guard guard = _solo();
        Meddler meddler = new Meddler();
        bytes32 id = _propose(guard, ann, _call(address(meddler), abi.encodeCall(Meddler.poke, ())));
        bytes32 other = _propose(guard, ann, _call(eve, ""));
        skip(DELAY);

        uint256 before = vm.snapshotState();
        meddler.aim(guard, id);
        guard.execute(id);
        assertEq(meddler.calls(), 1);
        assertEq(meddler.answer(), abi.encodeWithSelector(Guard.AlreadyRunning.selector));

        vm.revertToState(before);
        meddler.aim(guard, other);
        guard.execute(id);
        assertEq(meddler.answer(), abi.encodeWithSelector(Guard.AlreadyRunning.selector));
        assertEq(guard.proposal(other).executedAt, 0);
        guard.execute(other);
    }

    function test_emptyProposalIsRefused() public {
        Guard guard = _solo();
        vm.expectRevert(Guard.NothingToDo.selector);
        guard.propose(new Guard.Call[](0), 0, Guard.SignedBy(ann, "", ""));
    }

    // ---------------------------------------------------------------- handing contracts over

    function test_adoptsBothKindsOfOwnable() public {
        Guard guard = _solo();
        Practice twoStep = new Practice(ann);
        Token oneStep = new Token(ann);
        vm.startPrank(ann);
        twoStep.transferOwnership(address(guard));
        oneStep.transferOwnership(address(guard));
        vm.stopPrank();
        _adopt(guard, ann, address(twoStep));
        _adopt(guard, ann, address(oneStep));
        _adopt(guard, ann, address(oneStep));
        assertEq(twoStep.owner(), address(guard));
        assertEq(guard.contracts(), _list(address(twoStep), address(oneStep)));
    }

    function test_adoptNeedsTheOwnershipAndBothSignatures() public {
        Guard guard = _solo();
        Practice practice = new Practice(ann);
        Guard.SignedBy memory by = _signed(ann, guard.adoptDigest(address(practice), ann));
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(guard)));
        guard.adopt(address(practice), by);

        vm.prank(ann);
        practice.transferOwnership(address(guard));
        vm.expectRevert(Guard.BadKeySignature.selector);
        guard.adopt(address(practice), Guard.SignedBy(ann, by.wallet, ""));
        vm.expectRevert(Guard.BadWalletSignature.selector);
        guard.adopt(address(practice), Guard.SignedBy(ann, "", by.key));
        vm.expectRevert(abi.encodeWithSelector(Guard.NotAMember.selector, eve));
        guard.adopt(address(practice), Guard.SignedBy(eve, by.wallet, by.key));

        guard.adopt(address(practice), by);
        assertEq(practice.owner(), address(guard));
        vm.expectRevert(Guard.BadWalletSignature.selector);
        guard.adopt(address(practice), by);
    }

    function test_adoptChecksThatTheOwnerReallyChanged() public {
        Guard guard = _solo();
        address target = address(new KeepsItsOwner());
        Guard.SignedBy memory by = _signed(ann, guard.adoptDigest(target, ann));
        vm.expectRevert(abi.encodeWithSelector(Guard.NotOwned.selector, target));
        guard.adopt(target, by);
    }

    function test_contractCanLeaveAgain() public {
        Guard guard = _solo();
        Practice practice = _guarded(guard);
        bytes32 id = _propose(guard, ann, _call(address(practice), abi.encodeCall(Ownable.transferOwnership, (bob))));
        skip(DELAY);
        guard.execute(id);
        vm.prank(bob);
        practice.acceptOwnership();
        assertEq(practice.owner(), bob);
    }

    function test_upgradesAProxy() public {
        Guard guard = _solo();
        bytes memory start = abi.encodeCall(V1.version, ()); // a proxy has to be created with some call
        TransparentUpgradeableProxy proxy = new TransparentUpgradeableProxy(address(new V1()), ann, start);
        ProxyAdmin admin = ProxyAdmin(address(uint160(uint256(vm.load(address(proxy), ERC1967Utils.ADMIN_SLOT)))));
        vm.prank(ann);
        admin.transferOwnership(address(guard));
        _adopt(guard, ann, address(admin));

        address next = address(new V2());
        bytes32 id = _propose(
            guard,
            ann,
            _call(
                address(admin),
                abi.encodeCall(
                    ProxyAdmin.upgradeAndCall, (ITransparentUpgradeableProxy(payable(address(proxy))), next, "")
                )
            )
        );
        assertEq(V1(address(proxy)).version(), 1);
        skip(DELAY);
        guard.execute(id);
        assertEq(V1(address(proxy)).version(), 2);
    }

    function test_holdsRoles() public {
        Guard guard = _solo();
        Roles roles = new Roles(ann);
        bytes32 admin = roles.DEFAULT_ADMIN_ROLE();
        vm.startPrank(ann);
        roles.grantRole(admin, address(guard));
        roles.renounceRole(admin, ann);
        vm.stopPrank();

        Guard.Call[] memory calls = new Guard.Call[](2);
        calls[0] = Guard.Call(address(roles), 0, abi.encodeCall(roles.grantRole, (roles.FEE_ROLE(), address(guard))));
        calls[1] = Guard.Call(address(roles), 0, abi.encodeCall(Roles.setFee, (30)));
        bytes32 id = _propose(guard, ann, calls);
        skip(DELAY);
        guard.execute(id);
        assertEq(roles.fee(), 30);
    }

    // ---------------------------------------------------------------- reads

    function test_proposalsComeNewestFirst() public {
        Guard guard = _solo();
        bytes32 a = _propose(guard, ann, _call(address(1), "a"));
        bytes32 b = _propose(guard, ann, _call(address(1), "b"));
        bytes32 c = _propose(guard, ann, _call(address(1), "c"));
        assertEq(guard.proposalCount(), 3);
        Guard.ProposalView[] memory page = guard.proposals(0, 2);
        assertEq(page.length, 2);
        assertEq(page[0].id, c);
        assertEq(page[1].id, b);
        page = guard.proposals(2, 5);
        assertEq(page.length, 1);
        assertEq(page[0].id, a);
        assertEq(page[0].calls[0].data, "a");
        assertEq(guard.proposals(3, 5).length, 0);
        assertEq(guard.proposals(9, 5).length, 0);
    }
}
