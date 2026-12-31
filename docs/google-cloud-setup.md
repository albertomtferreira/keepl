# Google Cloud setup

How to switch on phone alerts, the lasting Google Photos connection and Cloud Run hosting. Nothing here runs automatically: the project owner does each step.

Commands are for [Cloud Shell](https://shell.cloud.google.com), opened in a clone of this repository on the branch being deployed. They use the existing Firebase project and can be run step by step. Set these first, and again if Cloud Shell restarts:

```bash
export PROJECT_ID=your-firebase-project-id REGION=europe-west2
export BUCKET=$PROJECT_ID.firebasestorage.app
gcloud config set project $PROJECT_ID
```

Order matters. Finish steps 1 to 5 before releasing this version anywhere, including Vercel. Without them Photos shows "not set up" and alerts cannot be turned on. Everything else keeps working.

## 1. Billing, services and the photo bucket

1. The project needs the Blaze (pay as you go) plan, which Cloud Storage and Cloud Run require. Set a budget alert under Billing.
2. In the Firebase console open **Storage**, choose **Get started**, pick a location, and start in **production mode**. If the bucket shown is not `$BUCKET`, change `BUCKET` to match.
3. Enable the services:

```bash
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com cloudscheduler.googleapis.com photospicker.googleapis.com
```

## 2. Google sign-in client for Photos

In the Google Cloud console, under **Google Auth Platform**:

1. **Data access**: add the scope `https://www.googleapis.com/auth/photospicker.mediaitems.readonly`.
2. **Audience**: set publishing status to **In production**. While it is **Testing**, Google ends every connection after about 7 days. Google may show an "unverified app" warning until the app is verified.
3. **Clients**: create a **Web application** client named `Keepl Photos`. Add an authorised redirect URI for every address Keepl is used at, for example `https://YOUR-ADDRESS/api/google/photos/callback`. The Cloud Run address is added in step 5.

Keep the client ID and secret for the next step. Never commit them.

## 3. Secrets

Create the alert keys and note both values:

```bash
npx --yes web-push@4.0.0 generate-vapid-keys
```

Create the generated secrets. Do this once: a new encryption key disconnects Google Photos for everyone, and new alert keys mean turning alerts on again.

```bash
openssl rand -base64 32 | tr -d '\n' | gcloud secrets create keepl-cron-secret --data-file=-
```

```bash
openssl rand -base64 32 | tr -d '\n' | gcloud secrets create keepl-token-encryption-key --data-file=-
```

Create the rest. Each command asks for its value without showing it:

```bash
for name in keepl-vapid-public-key keepl-vapid-private-key keepl-google-client-id keepl-google-client-secret; do read -rsp "$name: " value; echo; printf %s "$value" | gcloud secrets create $name --data-file=-; done; unset value
```

## 4. Permissions, rules and indexes

Keepl gets its own identity with only the access it needs:

```bash
gcloud iam service-accounts create keepl-run --display-name="Keepl"
```

```bash
export RUN_SA=keepl-run@$PROJECT_ID.iam.gserviceaccount.com
gcloud projects add-iam-policy-binding $PROJECT_ID --member=serviceAccount:$RUN_SA --role=roles/datastore.user --condition=None
gcloud storage buckets add-iam-policy-binding gs://$BUCKET --member=serviceAccount:$RUN_SA --role=roles/storage.objectAdmin
for name in keepl-vapid-public-key keepl-vapid-private-key keepl-google-client-id keepl-google-client-secret keepl-cron-secret keepl-token-encryption-key; do gcloud secrets add-iam-policy-binding $name --member=serviceAccount:$RUN_SA --role=roles/secretmanager.secretAccessor; done
```

Cloud Build needs its own identity that may build, deploy and act as Keepl. The last command lets your own account start builds with it; allow about two minutes for it to take effect:

```bash
gcloud iam service-accounts create keepl-build --display-name="Keepl build"
```

```bash
export BUILD_SA=keepl-build@$PROJECT_ID.iam.gserviceaccount.com
for role in roles/run.admin roles/artifactregistry.writer roles/logging.logWriter roles/storage.objectViewer; do gcloud projects add-iam-policy-binding $PROJECT_ID --member=serviceAccount:$BUILD_SA --role=$role --condition=None; done
gcloud iam service-accounts add-iam-policy-binding $RUN_SA --member=serviceAccount:$BUILD_SA --role=roles/iam.serviceAccountUser
gcloud iam service-accounts add-iam-policy-binding $BUILD_SA --member=user:$(gcloud config get-value account) --role=roles/iam.serviceAccountUser
```

Sign in to the Firebase tools once with `npx firebase-tools login --no-localhost`. Deploy the database and storage rules. They keep the current app working, so this is safe before the new version is live. Wait until the new `notifications` index is **Enabled** in the Firebase console.

```bash
npx firebase-tools deploy --only firestore:rules,firestore:indexes,storage --project $PROJECT_ID
```

## 5. Build and deploy to Cloud Run

```bash
gcloud artifacts repositories create keepl --repository-format=docker --location=$REGION
```

The address is known before the first deployment:

```bash
export APP_ORIGIN=https://keepl-$(gcloud projects describe $PROJECT_ID --format='value(projectNumber)').$REGION.run.app; echo $APP_ORIGIN
```

1. Add that address plus `/api/google/photos/callback` to the redirect URIs from step 2.
2. In Firebase, under **Authentication > Settings > Authorised domains**, add the address without `https://`.
3. Deploy. The three Firebase values are the public ones under **Project settings > Your apps**:

```bash
gcloud builds submit --config cloudbuild.yaml --service-account=projects/$PROJECT_ID/serviceAccounts/$BUILD_SA --substitutions=_REGION=$REGION,_PHOTO_BUCKET=$BUCKET,_APP_ORIGIN=$APP_ORIGIN,_FIREBASE_API_KEY=YOUR_API_KEY,_FIREBASE_APP_ID=YOUR_APP_ID,_FIREBASE_SENDER_ID=YOUR_SENDER_ID
```

For automatic deployments, create a Cloud Build trigger on the default branch with the same configuration file, service account and substitutions.

## 6. The reminder job

Checks every 15 minutes. An alert can therefore arrive up to 15 minutes after its set time. `--format=none` stops the command printing the secret.

```bash
gcloud scheduler jobs create http keepl-reminders --location=$REGION --schedule="*/15 * * * *" --time-zone=Etc/UTC --uri=$APP_ORIGIN/api/cron/reminders --http-method=POST --attempt-deadline=300s --headers="Authorization=Bearer $(gcloud secrets versions access latest --secret=keepl-cron-secret)" --format=none
```

Run it once and check that the last result is a success:

```bash
gcloud scheduler jobs run keepl-reminders --location=$REGION
```

## 7. On each phone

1. Open the new address and sign in. On iPhone, tap **Share > Add to Home Screen** and open Keepl from that icon. iPhone only allows alerts for installed apps.
2. Remove the old Keepl icon. It still points to the previous address.
3. In **Settings**, choose **Turn on alerts**, allow notifications, then **Send a test**.
4. In **Settings**, choose **Connect Photos** once.
5. Photos added before this version were only links that Google has since expired. Edit those memories and pick the photos again to save a copy.

Keep Vercel until all of this works, then retire it.

## Staying on Vercel instead

Set the server variables listed in `.env.example` in the Vercel project, including the `FIREBASE_ADMIN_*` values from a service account key with the roles in step 4. Point the scheduled job at the Vercel address. Vercel limits a request to 4.5 MB, so restoring a larger photo from an export fails there.
