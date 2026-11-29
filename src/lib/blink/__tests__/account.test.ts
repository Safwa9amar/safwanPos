import { describe, expect, it } from "vitest";

import {
  EMPTY_PROFILE,
  checkNewPin,
  checkPinChange,
  isDeletionBlockCode,
  isValidPin,
  isoDay,
  sanitizePin,
  splitFullName,
  toDeletionBody,
  toProfilePatch,
  toProfileValues,
  type ApiAuthUser,
} from "@/lib/blink/types/account";

const user: ApiAuthUser = {
  id: "u1",
  first_name: "Amine",
  middle_name: null,
  last_name: "Ben Ali",
  email: "a@b.dz",
  phone_number: "+213555123456",
  gender: "male",
  birthday: "1990-04-02T00:00:00.000Z",
  address: null,
  wilaya: "Alger",
  wilaya_code: "16",
  bank_rib: null,
  profile_picture: null,
};
const wilaya = (c: string) => (c === "31" ? "Oran" : c === "16" ? "Alger" : null);

describe("PIN rules (4 digits, like the server)", () => {
  it("accepts exactly 4 digits", () => {
    expect(isValidPin("1234")).toBe(true);
    expect(isValidPin("123")).toBe(false);
    expect(isValidPin("12345")).toBe(false);
    expect(isValidPin("12a4")).toBe(false);
  });
  it("sanitizes typing to digits, capped at 4", () => {
    expect(sanitizePin("12a3-45")).toBe("1234");
    expect(sanitizePin("")).toBe("");
  });
  it("setup: length first, then confirmation", () => {
    expect(checkNewPin("12", "12")).toBe("length");
    expect(checkNewPin("1234", "1235")).toBe("mismatch");
    expect(checkNewPin("1234", "1234")).toBeNull();
  });
  it("change: both PINs valid, confirmed, and different", () => {
    expect(checkPinChange("12", "5678", "5678")).toBe("length");
    expect(checkPinChange("1234", "5678", "5679")).toBe("mismatch");
    expect(checkPinChange("1234", "1234", "1234")).toBe("same_as_current");
    expect(checkPinChange("1234", "5678", "5678")).toBeNull();
  });
});

describe("profile mapping", () => {
  it("splits the full name into first + last like the app", () => {
    expect(splitFullName("Amine")).toEqual({ first_name: "Amine" });
    expect(splitFullName("  Amine  Ben   Ali ")).toEqual({ first_name: "Amine", last_name: "Ben Ali" });
    expect(splitFullName("   ")).toEqual({});
  });
  it("reads the API user into the form", () => {
    expect(toProfileValues(user)).toEqual({
      fullName: "Amine Ben Ali",
      gender: "male",
      birthday: "1990-04-02",
      email: "a@b.dz",
      wilayaCode: "16",
      bankRib: "",
    });
    expect(isoDay("2001-12-31")).toBe("2001-12-31");
    expect(isoDay(null)).toBe("");
  });
  it("sends only what changed", () => {
    const initial = toProfileValues(user);
    expect(toProfilePatch(initial, initial, wilaya)).toEqual({});
    expect(toProfilePatch({ ...initial, email: " new@b.dz " }, initial, wilaya)).toEqual({ email: "new@b.dz" });
    expect(toProfilePatch({ ...initial, fullName: "Sara Haddad" }, initial, wilaya)).toEqual({ first_name: "Sara", last_name: "Haddad" });
  });
  it("sends the wilaya name together with its code", () => {
    const initial = toProfileValues(user);
    expect(toProfilePatch({ ...initial, wilayaCode: "31" }, initial, wilaya)).toEqual({ wilaya: "Oran", wilaya_code: "31" });
    expect(toProfilePatch({ ...initial, wilayaCode: "99" }, initial, wilaya)).toEqual({});
  });
  it("never sends an emptied field (the server cannot clear one)", () => {
    const initial = toProfileValues(user);
    expect(toProfilePatch({ ...initial, email: "", birthday: "", gender: "" }, initial, wilaya)).toEqual({});
    expect(toProfilePatch({ ...EMPTY_PROFILE, bankRib: "  00799999 " }, EMPTY_PROFILE, wilaya)).toEqual({ bank_rib: "00799999" });
  });
});

describe("account deletion", () => {
  it("leaves empty fields out and caps the feedback", () => {
    expect(toDeletionBody(null, "   ")).toEqual({});
    expect(toDeletionBody("other", " bye ")).toEqual({ reason: "other", feedback: "bye" });
    expect(toDeletionBody(null, "x".repeat(1500)).feedback).toHaveLength(1000);
  });
  it("recognises the server's refusal codes", () => {
    expect(isDeletionBlockCode("dues")).toBe(true);
    expect(isDeletionBlockCode("open_orders")).toBe(true);
    expect(isDeletionBlockCode("nope")).toBe(false);
  });
});
