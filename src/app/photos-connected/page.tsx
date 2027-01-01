import { PhotosConnectedClient } from "./photos-connected-client";

export const metadata = { title: "Google Photos" };

export default async function PhotosConnectedPage({
  searchParams,
}: PageProps<"/photos-connected">) {
  const { photos } = await searchParams;
  return <PhotosConnectedClient connected={photos === "connected"} />;
}
