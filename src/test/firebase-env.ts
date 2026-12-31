// Import first in tests that load the Firebase client: it refuses to start
// without a key, even when nothing is called.
process.env.NEXT_PUBLIC_FIREBASE_API_KEY ??= "test";
