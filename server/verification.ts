/**
 * Performer identity + age verification hook.
 *
 * The prototype ships with a "manual" provider: the performer submits their legal
 * name and date of birth, and a moderator approves or rejects it in the admin panel
 * after checking ID out-of-band. To go live, implement VerificationProvider for a
 * real KYC/age-assurance vendor (e.g. Veriff, Yoti, Persona, Onfido): start() creates
 * a vendor session and returns a redirect URL; the vendor's webhook calls
 * completeVerification(). Never let a performer go on stage unless verify_status is
 * 'approved'.
 */
import { audit, db } from "./db.js";

export type StartResult = { ref: string; redirectUrl?: string; message: string };

export interface VerificationProvider {
  name: string;
  start(userId: number, input: { legalName: string; dob: string }): Promise<StartResult>;
}

export const manualProvider: VerificationProvider = {
  name: "manual",
  async start(userId) {
    return {
      ref: `manual-${userId}-${Date.now()}`,
      message: "Submitted. A moderator will review your ID before you can go on stage.",
    };
  },
};

export const provider: VerificationProvider = manualProvider;

export async function startVerification(userId: number, legalName: string, dob: string) {
  const result = await provider.start(userId, { legalName, dob });
  db.prepare(
    "UPDATE users SET verify_status = 'pending', verify_provider = ?, verify_ref = ?, legal_name = ? WHERE id = ?",
  ).run(provider.name, result.ref, legalName, userId);
  audit(userId, "verify.start", `user:${userId}`, { provider: provider.name, ref: result.ref });
  return result;
}

/** Called by a moderator (manual) or by a vendor webhook. */
export function completeVerification(userId: number, approved: boolean, actorId: number | null) {
  db.prepare("UPDATE users SET verify_status = ? WHERE id = ?").run(approved ? "approved" : "rejected", userId);
  if (!approved) db.prepare("UPDATE users SET on_stage = 0 WHERE id = ?").run(userId);
  audit(actorId, approved ? "verify.approve" : "verify.reject", `user:${userId}`);
}
