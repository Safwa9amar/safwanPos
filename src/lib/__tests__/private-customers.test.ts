import { describe, expect, it } from "vitest";

import { customerErrorKey, isCustomerConflict, rowActions } from "@/lib/private-customers";

describe("rowActions", () => {
  it("offers what the server allows for each status", () => {
    expect(rowActions("pending")).toEqual(["approve", "decline"]);
    expect(rowActions("member")).toEqual(["remove", "block"]);
    expect(rowActions("blocked")).toEqual(["unblock", "remove"]);
    expect(rowActions("declined")).toEqual([]);
  });
});

describe("errors", () => {
  it("maps server codes to copy", () => {
    expect(customerErrorKey("own_phone")).toBe("err_own_phone");
    expect(customerErrorKey("already_member")).toBe("err_already_member");
    expect(customerErrorKey("stale")).toBe("err_stale");
    expect(customerErrorKey("invalid_state")).toBe("err_stale");
    expect(customerErrorKey("nope")).toBeNull();
    expect(customerErrorKey(undefined)).toBeNull();
  });
  it("a stale / invalid_state 409 means refetch", () => {
    expect(isCustomerConflict("stale")).toBe(true);
    expect(isCustomerConflict("invalid_state")).toBe(true);
    expect(isCustomerConflict("own_phone")).toBe(false);
  });
});
