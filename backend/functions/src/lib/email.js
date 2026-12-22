import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

/**
 * Generates a Firebase Auth password-setup link for a newly created staff member
 * and dispatches it via configured delivery mechanism:
 * - If `MAIL_COLLECTION` (e.g. 'mail' for Firebase Trigger Email extension) is set, writes a mail doc.
 * - Otherwise skips external SMTP in emulator/dev and returns `{ sent: false, setupLink }` cleanly.
 */
export async function generateAndSendStaffPasswordSetupEmail({ email, name }) {
  const auth = getAuth();
  const setupLink = await auth.generatePasswordResetLink(email);

  const mailCollection = process.env.MAIL_COLLECTION;
  if (mailCollection) {
    const db = getFirestore();
    await db.collection(mailCollection).add({
      to: [email],
      message: {
        subject: 'Set up your AthleitPRO CRM account password',
        text:
          `Hello ${name},\n\n` +
          `Your AthleitPRO CRM account has been created.\n` +
          `Please set your password using this link:\n${setupLink}\n`,
      },
      createdAt: new Date().toISOString(),
    });
    return { sent: true, setupLink };
  }

  return { sent: false, setupLink };
}
