// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Test} from "forge-std/Test.sol";
import {Guard} from "../src/Guard.sol";
import {MockKeyring} from "./mocks/MockKeyring.sol";

contract Counter {
    address public owner;
    uint256 public total;

    function setOwner(address owner_) external {
        owner = owner_;
    }

    function add() external {
        require(msg.sender == owner);
        ++total;
    }
}

/// @notice Four people act at random, with right and wrong signatures, for themselves and for each other. This contract
/// keeps the rules in its own words and expects the guard to say yes exactly when they do.
contract Actors is Test {
    enum Kind {
        Add,
        Configure,
        Instant
    }

    struct Action {
        Kind kind;
        address[] members;
        uint8 threshold;
        uint32 delay;
        bool instant;
        uint256 readyAt;
        bool known;
        bool ran;
    }

    struct Vote {
        uint256 key;
        uint256 term;
    }

    Guard public guard;
    Counter public counter = new Counter();
    MockKeyring keyring = new MockKeyring();

    address[] people;
    mapping(address => uint256) walletKeyOf;
    mapping(address => uint256) keyOf;
    mapping(address => uint256) activeKeyOf;
    mapping(address => uint256) lastKeyOf;
    uint256 nextKey = 1;

    address[] members;
    uint8 threshold = 2;
    uint32 delay = 1 days;
    uint256 term = 1;
    bool addIsInstant;

    bytes32[] ids;
    mapping(bytes32 => Action) actions;
    mapping(bytes32 => mapping(address => Vote)) votes;

    uint256 public adds;
    uint256 public changes;
    uint256 public instantAdds;
    uint256 public expiries;
    string public broken;

    constructor() {
        vm.warp(1_800_000_000);
        for (uint256 i; i < 4; ++i) {
            (address person, uint256 walletKey) = makeAddrAndKey(string(abi.encodePacked("person", i)));
            people.push(person);
            walletKeyOf[person] = walletKey;
            _setKey(person, nextKey++, true);
            if (i < 3) members.push(person);
        }
        guard = new Guard(keyring, members, threshold, delay);
        counter.setOwner(address(guard));
    }

    // ---------------------------------------------------------------- the rules

    function _isIn(address[] storage list, address person) internal view returns (bool) {
        for (uint256 i; i < list.length; ++i) {
            if (list[i] == person) return true;
        }
        return false;
    }

    function _enough(bytes32 id) internal view returns (bool) {
        uint256 n;
        for (uint256 i; i < members.length; ++i) {
            Vote storage v = votes[id][members[i]];
            if (v.key != 0 && v.key == keyOf[members[i]] && v.term == term) ++n;
        }
        return n >= threshold;
    }

    function _mayRun(bytes32 id) internal view returns (bool) {
        Action storage a = actions[id];
        if (a.ran || a.readyAt == 0 || !_enough(id) || block.timestamp > a.readyAt + 14 days) return false;
        if (block.timestamp < a.readyAt) return a.kind == Kind.Add && addIsInstant;
        if (a.kind != Kind.Configure) return true;
        uint256 active;
        for (uint256 i; i < a.members.length; ++i) {
            bool works = keyOf[a.members[i]] == activeKeyOf[a.members[i]];
            if (works) ++active;
            else if (!_isIn(members, a.members[i])) return false;
        }
        return active >= a.threshold;
    }

    function _noteVote(bytes32 id, address person, bool approving, bool before) internal {
        votes[id][person] = approving ? Vote(keyOf[person], term) : Vote(0, 0);
        if (!_enough(id)) actions[id].readyAt = 0;
        else if (!before) actions[id].readyAt = block.timestamp + delay;
    }

    function _expect(bool expected, bool happened, string memory what) internal {
        if (expected != happened && bytes(broken).length == 0) {
            broken = string.concat(what, expected ? ": refused, but the rules allow it" : ": done against the rules");
        }
    }

    // ---------------------------------------------------------------- what people do

    /// @dev Two times in five something is wrong with the signatures.
    function _signed(uint256 who, bytes32 id, bool approving, uint256 luck)
        internal
        view
        returns (Guard.SignedBy memory by, address sender, bool right)
    {
        address person = people[who];
        address other = people[(who + 1 + (luck / 8) % 3) % 4];
        bytes32 digest = guard.voteDigest(id, person, approving);
        by.member = person;
        by.key = keyring.sign(keyOf[person], digest);
        sender = person;
        right = keyOf[person] == activeKeyOf[person];
        luck %= 10;
        if (luck == 0) by.key = keyring.sign(keyOf[other], digest);
        if (luck == 1) by.key = keyring.sign(keyOf[person], guard.voteDigest(id, person, !approving));
        if (luck > 1 && luck < 6) sender = other;
        if (luck == 3) by.wallet = _sign(other, digest);
        if (luck == 4 || luck == 5) by.wallet = _sign(person, digest);
        if (luck < 4) right = false;
    }

    function _sign(address person, bytes32 digest) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(walletKeyOf[person], digest);
        return abi.encodePacked(r, s, v);
    }

    function propose(uint256 who, uint256 kind, uint256 pick, uint256 luck, uint256 salt) external {
        who %= 4;
        salt %= 64;
        kind %= 8;
        Action memory a;
        a.known = true;
        Guard.Call[] memory calls = new Guard.Call[](1);
        if (kind > 2) {
            calls[0] = Guard.Call(address(counter), 0, abi.encodeCall(Counter.add, ()));
        } else if (kind == 2) {
            a.kind = Kind.Instant;
            a.instant = pick % 2 == 0;
            calls[0] = Guard.Call(
                address(guard),
                0,
                abi.encodeCall(Guard.setInstant, (address(counter), Counter.add.selector, a.instant))
            );
        } else {
            a.kind = Kind.Configure;
            a.members = new address[](2 + (pick / 4) % 2);
            for (uint256 i; i < a.members.length; ++i) {
                a.members[i] = people[(pick % 4 + i) % 4];
            }
            a.threshold = uint8(1 + (pick / 8) % 2);
            a.delay = uint32((pick / 16) % 2 days);
            calls[0] = Guard.Call(
                address(guard), 0, abi.encodeCall(Guard.configure, (a.members, a.threshold, a.delay))
            );
        }
        bytes32 id = guard.proposalId(calls, bytes32(salt));
        (Guard.SignedBy memory by, address sender, bool right) = _signed(who, id, true, luck);
        bool expected = right && _isIn(members, people[who]) && !actions[id].known;

        vm.prank(sender);
        (bool ok,) = address(guard).call(abi.encodeCall(Guard.propose, (calls, bytes32(salt), by)));
        _expect(expected, ok, "propose");
        if (!ok) return;
        ids.push(id);
        actions[id] = a;
        _noteVote(id, people[who], true, false);
    }

    function vote(uint256 who, uint256 which, bool approving, uint256 luck) external {
        if (ids.length == 0) return;
        who %= 4;
        bytes32 id = _recent(which);
        if (luck % 5 != 0) approving = true;
        (Guard.SignedBy memory by, address sender, bool right) = _signed(who, id, approving, luck / 5);
        bool expected = right && _isIn(members, people[who]) && !actions[id].ran;
        bool before = actions[id].readyAt != 0 && _enough(id);

        vm.prank(sender);
        (bool ok,) = address(guard).call(
            approving ? abi.encodeCall(Guard.approve, (id, by)) : abi.encodeCall(Guard.withdraw, (id, by))
        );
        _expect(expected, ok, "vote");
        if (ok) _noteVote(id, people[who], approving, before);
    }

    function run(uint256 who, uint256 which) external {
        if (ids.length == 0) return;
        bytes32 id = _recent(which);
        Action storage a = actions[id];
        bool expected = _mayRun(id);
        if (!a.ran && _enough(id) && a.readyAt != 0 && block.timestamp > a.readyAt + 14 days) ++expiries;

        vm.prank(people[who % 4]);
        (bool ok,) = address(guard).call(abi.encodeCall(Guard.execute, (id)));
        _expect(expected, ok, "run");
        if (!ok) return;
        a.ran = true;
        if (a.kind == Kind.Add) {
            ++adds;
            if (block.timestamp < a.readyAt) ++instantAdds;
        } else if (a.kind == Kind.Instant) {
            addIsInstant = a.instant;
        } else {
            ++changes;
            ++term;
            (members, threshold, delay) = (a.members, a.threshold, a.delay);
        }
    }

    function _recent(uint256 which) internal view returns (bytes32) {
        uint256 back = which % 3;
        return ids[back < ids.length ? ids.length - 1 - back : 0];
    }

    function changeKey(uint256 who, uint256 luck) external {
        address person = people[who % 4];
        if (luck % 8 == 0) _setKey(person, nextKey++, luck % 16 == 0);
        else if (luck % 8 == 1 && lastKeyOf[person] != 0) _setKey(person, lastKeyOf[person], true);
    }

    function activate(uint256 who) external {
        address person = people[who % 4];
        activeKeyOf[person] = keyOf[person];
        keyring.commitAndActivate(person, keyOf[person]);
    }

    function _setKey(address person, uint256 key, bool active) internal {
        (lastKeyOf[person], keyOf[person]) = (keyOf[person], key);
        if (active) {
            activeKeyOf[person] = keyOf[person];
            keyring.commitAndActivate(person, keyOf[person]);
        } else {
            keyring.commit(person, keyOf[person]);
        }
    }

    function pass(uint256 time) external {
        skip(time % 24 == 0 ? 15 days : time % 2 days);
    }

    function steal(uint256 who) external {
        vm.prank(people[who % 4]);
        (bool ok,) = address(counter).call(abi.encodeCall(Counter.add, ()));
        _expect(false, ok, "steal");
    }

    function check() external view {
        assertEq(broken, "");
        assertEq(counter.total(), adds);
        assertEq(guard.members(), members);
        assertEq(guard.threshold(), threshold);
        for (uint256 i; i < ids.length && i < 5; ++i) {
            bytes32 id = ids[ids.length - 1 - i];
            Action storage a = actions[id];
            if (!a.ran) assertEq(guard.proposal(id).readyAt, _enough(id) ? a.readyAt : 0);
        }
    }
}

/// forge-config: default.invariant.runs = 64
/// forge-config: default.invariant.depth = 200
contract GuardInvariants is Test {
    Actors actors;

    function setUp() public {
        actors = new Actors();
        targetContract(address(actors));
        bytes4[] memory acts = new bytes4[](12);
        acts[0] = Actors.propose.selector;
        for (uint256 i = 1; i < 5; ++i) {
            acts[i] = Actors.vote.selector;
        }
        acts[5] = acts[6] = acts[7] = Actors.run.selector;
        acts[8] = Actors.changeKey.selector;
        acts[9] = Actors.activate.selector;
        acts[10] = Actors.pass.selector;
        acts[11] = Actors.steal.selector;
        targetSelector(FuzzSelector(address(actors), acts));
    }

    function invariant_theGuardFollowsTheRules() public view {
        actors.check();
    }

    /// @dev The same people on a long fixed walk, to show that the runs above are not all refusals.
    function test_theActorsGetThingsDone() public {
        uint256 seed = 7;
        for (uint256 i; i < 6000; ++i) {
            seed = uint256(keccak256(abi.encode(seed)));
            uint256 a = seed >> 8;
            uint256 b = seed >> 72;
            uint256 c = seed >> 136;
            uint256 d = seed >> 200;
            uint256 what = seed % 12;
            if (what == 0) actors.propose(a, b, c, d, i);
            else if (what < 5) actors.vote(a, b, c % 2 == 0, d);
            else if (what < 8) actors.run(a, b);
            else if (what == 8) actors.changeKey(a, b);
            else if (what == 9) actors.activate(a);
            else if (what == 10) actors.pass(a);
            else actors.steal(a);
        }
        actors.check();
        emit log_named_uint("adds after the delay", actors.adds() - actors.instantAdds());
        emit log_named_uint("adds without it", actors.instantAdds());
        emit log_named_uint("changes of the settings", actors.changes());
        emit log_named_uint("tries after the window", actors.expiries());
        assertGt(actors.adds() - actors.instantAdds(), 20);
        assertGt(actors.instantAdds(), 5);
        assertGt(actors.changes(), 10);
        assertGt(actors.expiries(), 10);
    }
}
