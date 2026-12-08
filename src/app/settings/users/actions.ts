"use server";

import { codeOf } from "@/lib/blink/error-code";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { apiMessage } from "@/lib/blink/finance";
import { getSession, sessionMay } from "@/lib/blink/session";
import { cleanOverrides } from "@/lib/permissions";
import type { ApiStaff, StaffMember } from "@/lib/blink/types/settings";

/*
 * Staff = the till operators of this store (`pos_staff`): manager / cashier / repair, each with a
 * 4–6 digit PIN they unlock the till with. The Blink merchant (the owner) is not a staff row.
 * blink-server (`/pos/staff`, owner/manager only) enforces every rule again.
 */

const PIN = z.string().regex(/^\d{4,6}$/, "PIN must be 4 to 6 digits");

const StaffFormSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Name is required").max(80),
  role: z.enum(["manager", "cashier", "repair"]),
  /** Required on create, optional on edit (blank keeps the current PIN). */
  pin: z.string().optional().or(z.literal("")),
  isActive: z.enum(["true", "false"]).optional(),
  /** Owner only: the label shown instead of the role name ("" clears it). */
  title: z.string().trim().max(40).optional(),
  /** Owner only: JSON of the stored overrides, or "null" to go back to the role's defaults. Absent = leave as is. */
  permissions: z.string().optional(),
});

const toStaff = (r: ApiStaff): StaffMember => ({
  id: r.id,
  name: r.name,
  role: r.role,
  isActive: r.is_active,
  createdAt: new Date(r.created_at),
  title: r.title ?? null,
  permissions: cleanOverrides(r.permissions),
  lastUnlockAt: r.last_unlock_at ?? null,
});

/** Lists the store's staff. Owner/manager only. */
export async function getStaff() {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };
  if (!(await sessionMay("staff_manage"))) {
    return { error: "Only an administrator can manage staff." };
  }

  try {
    const { staff } = await blinkFetch<{ staff: ApiStaff[] }>("/pos/staff");
    return { staff: staff.map(toStaff) };
  } catch (error) {
    return { error: apiMessage(error, "Failed to load staff."), code: codeOf(error) };
  }
}

/** Creates or updates a staff member (name, role, PIN set/reset, active). */
export async function upsertStaff(formData: FormData) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };
  if (!(await sessionMay("staff_manage"))) {
    return { error: "Only an administrator can manage staff." };
  }

  const validated = StaffFormSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!validated.success) {
    return { errors: validated.error.flatten().fieldErrors };
  }
  const { id, name, role, pin, isActive, title, permissions } = validated.data;

  // Title and permissions are the owner's alone (a manager sending them is refused by the server too: 403 owner_only).
  let permissionsBody: { permissions: Record<string, boolean> | null } | Record<string, never> = {};
  if (permissions !== undefined) {
    if (session.posRole !== "owner") return { error: "Only the owner can change permissions.", code: "owner_only" };
    try {
      permissionsBody = { permissions: permissions === "null" ? null : cleanOverrides(JSON.parse(permissions)) };
    } catch {
      return { error: "Invalid permissions.", code: "invalid_permission" };
    }
  }
  if (title !== undefined && session.posRole !== "owner") return { error: "Only the owner can change the title.", code: "owner_only" };
  const titleBody = title !== undefined ? { title: title === "" ? null : title } : {};

  if (!id && !pin) return { errors: { pin: ["A PIN is required for new staff."] } };
  if (pin) {
    const pinCheck = PIN.safeParse(pin);
    if (!pinCheck.success) return { errors: { pin: [pinCheck.error.issues[0].message] } };
  }

  try {
    if (id) {
      await blinkFetch(`/pos/staff/${id}`, {
        method: "PATCH",
        body: {
          name,
          role,
          ...(pin ? { pin } : {}),
          ...(isActive ? { is_active: isActive === "true" } : {}),
          ...titleBody,
          ...permissionsBody,
        },
      });
    } else {
      await blinkFetch("/pos/staff", { method: "POST", body: { name, role, pin, ...titleBody, ...permissionsBody } });
    }
    revalidatePath("/settings/users");
    return { success: true };
  } catch (error) {
    if (error instanceof BlinkApiError && error.status === 404) {
      return { error: "Staff member not found." };
    }
    return { error: apiMessage(error, "Failed to save staff member."), code: codeOf(error) };
  }
}

/** Activates / deactivates a staff member (a deactivated one cannot unlock the till). */
export async function setStaffActive(staffId: string, isActive: boolean) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };
  if (!(await sessionMay("staff_manage"))) {
    return { error: "Only an administrator can manage staff." };
  }

  try {
    await blinkFetch(`/pos/staff/${staffId}`, { method: "PATCH", body: { is_active: isActive } });
    revalidatePath("/settings/users");
    return { success: true };
  } catch (error) {
    return { error: apiMessage(error, "Failed to update staff member."), code: codeOf(error) };
  }
}

export async function deleteStaff(staffId: string) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };
  if (!(await sessionMay("staff_manage"))) {
    return { error: "Only an administrator can manage staff." };
  }

  try {
    await blinkFetch(`/pos/staff/${staffId}`, { method: "DELETE" });
    revalidatePath("/settings/users");
    return { success: true };
  } catch (error) {
    return { error: apiMessage(error, "Failed to delete staff member."), code: codeOf(error) };
  }
}
