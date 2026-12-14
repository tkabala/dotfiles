// Pure logic of the Herdr app's own Spaces list (dot_config/herdr-app/mods/sheet-side-mine/order.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { orderMachines, moveMachine } from "../../dot_config/herdr-app/mods/sheet-side-mine/order.js";

test("no saved order keeps this computer first, then the given order", () =>
  assert.deepEqual(orderMachines([null, "a", "b"], []), [null, "a", "b"]));

test("saved order wins, this computer saved as an empty name", () =>
  assert.deepEqual(orderMachines([null, "a", "b"], ["b", "", "a"]), ["b", null, "a"]));

test("machines not saved yet go last, in their given order", () =>
  assert.deepEqual(orderMachines([null, "a", "b", "c"], ["c", ""]), ["c", null, "a", "b"]));

test("saved machines that are gone are skipped", () =>
  assert.deepEqual(orderMachines([null, "a"], ["gone", "a"]), ["a", null]));

test("dragging down puts the machine in the target's place", () =>
  assert.deepEqual(moveMachine([null, "a", "b"], null, "b"), ["a", "b", ""]));

test("dragging up puts the machine in the target's place", () =>
  assert.deepEqual(moveMachine([null, "a", "b"], "b", null), ["b", "", "a"]));

test("dropping on itself changes nothing", () =>
  assert.deepEqual(moveMachine([null, "a"], "a", "a"), ["", "a"]));
