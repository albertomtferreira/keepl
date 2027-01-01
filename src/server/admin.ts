import {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
  type App,
} from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";

const appName = "keepl-server";

export function adminProjectId() {
  return (
    process.env.FIREBASE_ADMIN_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
  );
}

function adminApp(): App {
  const existing = getApps().find((app) => app.name === appName);
  if (existing) return existing;
  const projectId = adminProjectId();
  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY;
  const emulated = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  if (emulated && !projectId?.startsWith("demo-"))
    throw new Error("emulator-project-required");
  return initializeApp(
    {
      projectId,
      storageBucket: photoBucketName(),
      // Cloud Run supplies credentials itself. Other hosts use an explicit key.
      ...(emulated
        ? {}
        : {
            credential:
              clientEmail && privateKey
                ? cert({
                    projectId,
                    clientEmail,
                    privateKey: privateKey.replace(/\\n/g, "\n"),
                  })
                : applicationDefault(),
          }),
    },
    appName,
  );
}

function photoBucketName() {
  return (
    process.env.PHOTO_STORAGE_BUCKET ||
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
    `${adminProjectId()}.firebasestorage.app`
  );
}

export const adminDb = () => getFirestore(adminApp());
export const adminAuth = () => getAuth(adminApp());
export const photoBucket = () => getStorage(adminApp()).bucket();
