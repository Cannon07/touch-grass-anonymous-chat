import { PHOTO_MAX_BYTES, type RealPerson } from "@touch-grass/shared";
import type { Sql } from "./db.ts";
import { UserError } from "./errors.ts";
import { screen } from "./screen.ts";

export function realPerson(row: { real_name: string; about: string; photo: Buffer | null }): RealPerson {
  return {
    name: row.real_name,
    about: row.about,
    photo: row.photo ? `data:image/jpeg;base64,${row.photo.toString("base64")}` : null,
  };
}

/** Lower-case words without accents. Only Latin accents go: in many scripts the marks are vowels. */
export const searchWords = (text: string): string[] =>
  text.normalize("NFKD").replace(/[̀-ͯ]/g, "").normalize("NFC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/**
 * Asks for a name to be verified. A real identity provider will take over from here and also check
 * the person's age. Until there is one, only the developer tools can approve it.
 */
export async function requestVerification(sql: Sql, accountId: string, input: string): Promise<void> {
  const name = input.normalize("NFC").trim().replace(/\s+/g, " ");
  if (!/^\p{L}[\p{L}\p{M} .'’-]+$/u.test(name)) {
    throw new UserError(422, "real_name", "Enter your name as it appears on your ID.");
  }
  const rows = await sql`
    insert into identity.profiles as p (account_id, real_name, search_name)
    values (${accountId}, ${name}, ${searchWords(name).map((w) => ` ${w}`).join("")})
    on conflict (account_id) do update set real_name = excluded.real_name, search_name = excluded.search_name, state = 'pending'
    where p.state <> 'verified' returning 1`;
  if (rows.length === 0) throw new UserError(409, "already_verified", "Your name is already verified.");
}

export async function finishVerification(sql: Sql, accountId: string, approved: boolean): Promise<void> {
  await sql`
    update identity.profiles set state = ${approved ? "verified" : "declined"}, verified_at = ${approved ? sql`now()` : null}
    where account_id = ${accountId} and state = 'pending'`;
}

export async function updateProfile(
  sql: Sql, accountId: string, change: { about: string; searchable: boolean; showDistance: boolean },
): Promise<void> {
  const about = change.about.trim().replace(/\s+/g, " ");
  if (about) screen(about);
  await sql.begin(async (tx) => {
    const [row] = await tx<{ state: string; has_photo: boolean }[]>`
      select state, photo is not null as has_photo from identity.profiles where account_id = ${accountId} for update`;
    if (row?.state !== "verified") throw new UserError(403, "not_verified", "Verify your name first.");
    if (change.searchable && !about && !row.has_photo) {
      throw new UserError(422, "too_bare", "Add a photo or a few words about you first, so people can tell you apart from others with your name.");
    }
    await tx`
      update identity.profiles set about = ${about}, searchable = ${change.searchable},
        show_distance = ${change.searchable && change.showDistance}
      where account_id = ${accountId}`;
    if (change.searchable) {
      await tx`insert into identity.aliases (account_id, kind) values (${accountId}, 'profile')
        on conflict (account_id) where kind = 'profile' do nothing`;
    }
  });
}

export async function setPhoto(sql: Sql, accountId: string, base64: string | null): Promise<void> {
  const photo = base64 === null ? null : Buffer.from(base64, "base64");
  if (photo && (photo.length > PHOTO_MAX_BYTES || photo.readUIntBE(0, 3) !== 0xffd8ff)) {
    throw new UserError(422, "photo", "That photo can't be used. Try another one.");
  }
  const [profile] = await sql`select 1 from identity.profiles where account_id = ${accountId} and state = 'verified'`;
  if (!profile) throw new UserError(403, "not_verified", "Verify your name first.");
  const rows = await sql`
    update identity.profiles set photo = ${photo} where account_id = ${accountId}
      and (${photo !== null} or about <> '' or not searchable) returning 1`;
  if (rows.length === 0) {
    throw new UserError(409, "photo", "You can't remove this yet. Write a few words about you first, or turn off search.");
  }
}
