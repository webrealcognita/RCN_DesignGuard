"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { safeNext } from "@/lib/auth/safeNext";
import { signIn } from "@/lib/auth/session";
import { SESSION_COOKIE } from "@/lib/auth/token";

export type SignInState = { error?: string };

export async function signInAction(_prev: SignInState, form: FormData): Promise<SignInState> {
  const result = await signIn(String(form.get("email") ?? ""), String(form.get("password") ?? ""));
  if (!result.ok) return { error: result.error };
  cookies().set(SESSION_COOKIE, result.token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 28800,
    secure: process.env.COOKIE_SECURE === "true",
  });
  redirect(safeNext(String(form.get("next") ?? "")));
}
