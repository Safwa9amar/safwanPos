"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { UserRole } from "@prisma/client";

import prisma from "@/lib/prisma";
import { getSession } from "@/lib/auth";

/**
 * Fields the signed-in admin may set on a staff account.
 *
 * `subscriptionStatus` and `trialEndsAt` are deliberately absent: they are
 * billing state owned by the platform, and accepting them from a form let any
 * user grant themselves an unlimited subscription.
 */
const UserFormSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Name is required").max(100),
  email: z.string().email("Invalid email"),
  role: z.nativeEnum(UserRole),
  password: z.string().min(10, "Password must be at least 10 characters").optional().or(z.literal("")),
});

/** Columns safe to send to the browser. Never includes `password`. */
const SAFE_USER_FIELDS = {
  id: true,
  name: true,
  email: true,
  role: true,
  createdAt: true,
  updatedAt: true,
  createdById: true,
  emailVerified: true,
  subscriptionStatus: true,
  trialEndsAt: true,
} as const;

/**
 * Lists the signed-in admin's own account plus the staff accounts they created.
 *
 * The admin id is resolved from the session. The previous version took it as an
 * argument and returned full `User` rows, so any caller could dump every
 * account in the database including bcrypt password hashes.
 */
export async function getUsers() {
  const session = await getSession();
  if (!session) {
    return { error: "You are not signed in." };
  }
  if (session.role !== "ADMIN") {
    return { error: "Only an administrator can manage users." };
  }

  try {
    const users = await prisma.user.findMany({
      where: {
        OR: [{ id: session.id }, { createdById: session.id }],
      },
      select: SAFE_USER_FIELDS,
      orderBy: { createdAt: "desc" },
    });
    return { users };
  } catch (error) {
    console.error("Failed to fetch users:", error);
    return { error: "Failed to load users." };
  }
}

/**
 * Creates or updates a staff account belonging to the signed-in admin.
 *
 * Guards, all of which the previous version lacked:
 *  - the caller must be a signed-in ADMIN;
 *  - the target must be the caller or an account the caller created;
 *  - an admin cannot change their own role, which prevented the escalation
 *    where a staff member submitted their own id with `role=ADMIN`.
 */
export async function upsertUser(formData: FormData) {
  const session = await getSession();
  if (!session) {
    return { error: "You are not signed in." };
  }
  if (session.role !== "ADMIN") {
    return { error: "Only an administrator can manage users." };
  }

  const validatedFields = UserFormSchema.safeParse(
    Object.fromEntries(formData.entries())
  );

  if (!validatedFields.success) {
    return { errors: validatedFields.error.flatten().fieldErrors };
  }

  const { id, name, email, role, password } = validatedFields.data;
  const adminId = session.id;

  try {
    if (id) {
      const userToUpdate = await prisma.user.findFirst({
        where: {
          id,
          OR: [{ id: adminId }, { createdById: adminId }],
        },
        select: { id: true },
      });

      if (!userToUpdate) {
        return {
          error:
            "User not found or you do not have permission to edit this user.",
        };
      }

      const isSelf = id === adminId;

      if (isSelf && role !== session.role) {
        return { error: "You cannot change your own role." };
      }

      const updatedUser = await prisma.user.update({
        where: { id },
        data: {
          name,
          email,
          // An admin editing their own record keeps their existing role.
          ...(isSelf ? {} : { role }),
          ...(password
            ? { password: await bcrypt.hash(password, 10) }
            : {}),
        },
        select: SAFE_USER_FIELDS,
      });

      revalidatePath("/settings/users");
      return { success: true, user: updatedUser };
    }

    // Creating a new staff account.
    if (!password) {
      return { errors: { password: ["Password is required for new users."] } };
    }

    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existingUser) {
      return { errors: { email: ["This email address is already in use."] } };
    }

    const newUser = await prisma.user.create({
      data: {
        name,
        email,
        role,
        password: await bcrypt.hash(password, 10),
        // Staff inherit the admin's tenant and are pre-verified.
        createdById: adminId,
        emailVerified: new Date(),
      },
      select: SAFE_USER_FIELDS,
    });

    revalidatePath("/settings/users");
    return { success: true, user: newUser };
  } catch (error: unknown) {
    console.error("Error upserting user:", error);
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "P2002"
    ) {
      return { errors: { email: ["This email address is already in use."] } };
    }
    return { error: "An unknown error occurred." };
  }
}

/**
 * Deletes a staff account the signed-in admin created.
 *
 * The admin id is resolved from the session. Previously it was an argument with
 * no guard, and passing `undefined` made Prisma drop the `createdById` filter
 * entirely, which allowed deleting any account in the database.
 */
export async function deleteUser(userId: string) {
  const session = await getSession();
  if (!session) {
    return { error: "You are not signed in." };
  }
  if (session.role !== "ADMIN") {
    return { error: "Only an administrator can manage users." };
  }
  if (!userId) {
    return { error: "No user was specified." };
  }
  if (userId === session.id) {
    return { error: "You cannot delete your own account." };
  }

  try {
    const userToDelete = await prisma.user.findFirst({
      where: { id: userId, createdById: session.id },
      select: { id: true },
    });

    if (!userToDelete) {
      return {
        error:
          "User not found or you do not have permission to delete this user.",
      };
    }

    await prisma.user.delete({ where: { id: userToDelete.id } });

    revalidatePath("/settings/users");
    return { success: true };
  } catch (error) {
    console.error("Error deleting user:", error);
    return { error: "Failed to delete user." };
  }
}
