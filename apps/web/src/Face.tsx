import { PHOTO_SIZE, type Chat, type RealPerson } from "@touch-grass/shared";
import { AnonymousAvatar } from "./Identity.tsx";

/** A real person, in focus: their photo, or a name plate with their initial. */
export function Face({ person, size = 44 }: { person: Pick<RealPerson, "name" | "photo">; size?: number }) {
  const style = { width: size, height: size, fontSize: size * 0.45 };
  return person.photo
    ? <img className="face revealed" style={style} src={person.photo} alt="" />
    : <span className="face revealed" style={style} aria-hidden="true">{[...person.name][0]}</span>;
}

/** What to call the other person: their real name once you may know it, otherwise their username. */
export const nameOf = (chat: Chat): string => chat.person?.name ?? chat.username!;

export const Avatar = ({ chat, size }: { chat: Chat; size: number }) =>
  chat.person ? <Face person={chat.person} size={size} /> : <AnonymousAvatar name={chat.username!} size={size} />;

/** Crops to a small square and re-encodes, which also strips the location and camera details photos carry. */
export async function toSmallJpeg(file: File): Promise<string> {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = PHOTO_SIZE;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE);
  context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE);
  image.close();
  return canvas.toDataURL("image/jpeg", 0.82).split(",")[1]!;
}
