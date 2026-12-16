import { PHOTO_MAX_BYTES, type RealPerson } from "@touch-grass/shared";
import type { Db, Sql } from "./db.ts";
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

/** Saves or updates the user's real name and marks the profile active immediately. */
export async function requestVerification(
  sql: Sql, accountId: string, input: string, extra: { about: string; searchable: boolean } = { about: "", searchable: true },
): Promise<void> {
  const about = cleanAbout(extra.about);
  const name = input.normalize("NFC").trim().replace(/\s+/g, " ");
  if (!/^\p{L}[\p{L}\p{M} .'’-]+$/u.test(name)) {
    throw new UserError(422, "real_name", "Enter your real name.");
  }
  await sql`
    insert into identity.profiles as p (account_id, real_name, search_name, about, search_when_verified, state, verified_at, searchable)
    values (${accountId}, ${name}, ${searchWords(name).map((w) => ` ${w}`).join("")}, ${about}, ${extra.searchable}, 'verified', now(), ${extra.searchable})
    on conflict (account_id) do update set real_name = excluded.real_name, search_name = excluded.search_name,
      about = excluded.about, search_when_verified = excluded.search_when_verified,
      state = 'verified', verified_at = coalesce(p.verified_at, now()), searchable = excluded.searchable`;
  await addProfileAlias(sql, accountId);
}

export async function finishVerification(sql: Sql, accountId: string, approved: boolean): Promise<void> {
  await sql.begin(async (tx) => {
    const [profile] = await tx<{ searchable: boolean }[]>`
      update identity.profiles set state = ${approved ? "verified" : "declined"}, verified_at = ${approved ? tx`now()` : null},
        searchable = ${approved} and search_when_verified
      where account_id = ${accountId} and state = 'pending' returning searchable`;
    if (profile?.searchable || approved) await addProfileAlias(tx, accountId);
  });
}

function cleanAbout(text: string): string {
  const about = text.trim().replace(/\s+/g, " ");
  if (about) screen(about);
  return about;
}

/** What stands for their real name in Nearby, Search, Contacts, and shareable links. */
export async function addProfileAlias(tx: Db, accountId: string): Promise<void> {
  await tx`insert into identity.aliases (account_id, kind) values (${accountId}, 'profile')
    on conflict (account_id) where kind = 'profile' do nothing`;
}

export async function updateProfile(
  sql: Sql, accountId: string, change: { name?: string; about: string; searchable: boolean; showDistance: boolean },
): Promise<void> {
  const about = cleanAbout(change.about);
  const realName = change.name?.normalize("NFC").trim().replace(/\s+/g, " ");
  if (realName !== undefined && !/^\p{L}[\p{L}\p{M} .'’-]+$/u.test(realName)) {
    throw new UserError(422, "real_name", "Enter your real name.");
  }
  await sql.begin(async (tx) => {
    const [row] = await tx<{ state: string }[]>`
      select state from identity.profiles where account_id = ${accountId} for update`;
    if (!row) throw new UserError(403, "not_ready", "Finish setting up your profile first.");
    await tx`
      update identity.profiles set
        real_name = coalesce(${realName ?? null}, real_name),
        search_name = coalesce(${realName ? searchWords(realName).map((w) => ` ${w}`).join("") : null}, search_name),
        about = ${about},
        searchable = ${change.searchable},
        show_distance = ${change.searchable && change.showDistance},
        state = 'verified'
      where account_id = ${accountId}`;
    await addProfileAlias(tx, accountId);
  });
}

export async function setPhoto(sql: Sql, accountId: string, base64: string | null): Promise<void> {
  const photo = base64 === null ? null : Buffer.from(base64, "base64");
  if (photo && (photo.length > PHOTO_MAX_BYTES || photo.readUIntBE(0, 3) !== 0xffd8ff)) {
    throw new UserError(422, "photo", "That photo can't be used. Try another one.");
  }
  const [profile] = await sql`select 1 from identity.profiles where account_id = ${accountId}`;
  if (!profile) throw new UserError(403, "not_ready", "Finish setting up your profile first.");
  await sql`update identity.profiles set photo = ${photo} where account_id = ${accountId}`;
}
