// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";

/// @title Practice
/// @notice A small contract with an owner, for trying a handover without risking a real one.
contract Practice is Ownable2Step {
    string public notice;
    bool public paused;

    event NoticeChanged(string notice);
    event PausedSet(bool paused);

    constructor(address owner_) Ownable(owner_) {}

    function setNotice(string calldata notice_) external onlyOwner {
        notice = notice_;
        emit NoticeChanged(notice_);
    }

    function pause() external onlyOwner {
        paused = true;
        emit PausedSet(true);
    }

    function unpause() external onlyOwner {
        paused = false;
        emit PausedSet(false);
    }
}

contract PracticeFactory {
    mapping(address creator => address[]) private _createdBy;

    event PracticeCreated(address indexed practice, address indexed creator);

    function create() external returns (address practice) {
        practice = address(new Practice(msg.sender));
        _createdBy[msg.sender].push(practice);
        emit PracticeCreated(practice, msg.sender);
    }

    function createdBy(address creator) external view returns (address[] memory) {
        return _createdBy[creator];
    }
}
