"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import bcrypt from "bcryptjs";

import prisma from "@/lib/prisma";
import { getSession } from "@/lib/auth";

const UpdateProfileSchema = z.object({
  name: z.string().trim().min(1, "Display name is required").max(100),
});

/**
 * Updates the signed-in user's own display name.
 *
 * The target is always the caller. The previous version took a `uid` form
 * field, which let anyone rename any account in the database.
 */
export async function updateProfile(formData: FormData) {
  const session = await getSession();
  if (!session) {
    return { error: "You are not signed in." };
  }

  const validatedFields = UpdateProfileSchema.safeParse(
    Object.fromEntries(formData.entries())
  );

  if (!validatedFields.success) {
    return { errors: validatedFields.error.flatten().fieldErrors };
  }

  try {
    await prisma.user.update({
      where: { id: session.id },
      data: { name: validatedFields.data.name },
    });
    revalidatePath("/settings/profile");
    return { success: true };
  } catch (error) {
    console.error("Failed to update profile:", error);
    return { error: "Failed to update profile." };
  }
}

const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Your current password is required"),
  newPassword: z
    .string()
    .min(10, "Password must be at least 10 characters")
    .max(200),
});

/**
 * Changes the signed-in user's own password.
 *
 * Requires the current password. The previous version accepted a `uid` form
 * field with no authentication at all, so anyone who knew a user id could set
 * that account's password and take it over.
 */
export async function changePassword(formData: FormData) {
  const session = await getSession();
  if (!session) {
    return { error: "You are not signed in." };
  }

  const validatedFields = ChangePasswordSchema.safeParse(
    Object.fromEntries(formData.entries())
  );

  if (!validatedFields.success) {
    return { errors: validatedFields.error.flatten().fieldErrors };
  }

  const { currentPassword, newPassword } = validatedFields.data;

  try {
    const user = await prisma.user.findUnique({
      where: { id: session.id },
      select: { password: true },
    });

    if (!user) {
      return { error: "You are not signed in." };
    }

    const currentPasswordMatches = await bcrypt.compare(
      currentPassword,
      user.password
    );

    if (!currentPasswordMatches) {
      return {
        errors: { currentPassword: ["That is not your current password."] },
      };
    }

    await prisma.user.update({
      where: { id: session.id },
      data: { password: await bcrypt.hash(newPassword, 10) },
    });

    return { success: true };
  } catch (error) {
    console.error("Failed to change password:", error);
    return { error: "Failed to change password." };
  }
}
