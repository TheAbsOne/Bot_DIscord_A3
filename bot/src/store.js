// Mọi thao tác với database D1 nằm ở đây.
import { SCHOOLS } from "../web/schools.js";

const MINUTE = 60_000, TTL = { link: 15 * MINUTE, web: 180 * 24 * 60 * MINUTE };

async function hash(token) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function people(db) {
  const { results } = await db.prepare("SELECT * FROM schedules").all();
  return SCHOOLS.map(({ key, name, code }) => {
    const row = results.find((r) => r.member === key);
    return { key, name, code, filled: !!row, classes: row ? JSON.parse(row.classes) : [], hand: row ? JSON.parse(row.hand) : {} };
  });
}

export async function save(db, person) {
  await db.prepare(`INSERT INTO schedules (member, classes, hand, updated_at) VALUES (?1, ?2, ?3, ?4)
    ON CONFLICT (member) DO UPDATE SET classes = ?2, hand = ?3, updated_at = ?4`)
    .bind(person.key, JSON.stringify(person.classes), JSON.stringify(person.hand), Date.now()).run();
}

export const memberOf = (db, discordId) => db.prepare("SELECT member FROM links WHERE discord_id = ?").bind(discordId).first("member");

export async function freeMembers(db) {
  const { results } = await db.prepare("SELECT member FROM links").all();
  return SCHOOLS.filter((s) => !results.some((r) => r.member === s.key));
}

// Nhận tên. Tên đã có người nhận hoặc người này đã có tên thì giữ nguyên. Trả về tên người này đang có.
export async function claim(db, discordId, member) {
  await db.prepare("INSERT INTO links (discord_id, member) VALUES (?, ?) ON CONFLICT DO NOTHING").bind(discordId, member).run();
  return memberOf(db, discordId);
}

export async function unclaim(db, discordId) {
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE discord_id = ?").bind(discordId),
    db.prepare("DELETE FROM links WHERE discord_id = ?").bind(discordId),
  ]);
}

export async function openSession(db, discordId, kind) {
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires < ?").bind(Date.now()),
    db.prepare("INSERT INTO sessions (hash, discord_id, kind, expires) VALUES (?, ?, ?, ?)")
      .bind(await hash(token), discordId, kind, Date.now() + TTL[kind]),
  ]);
  return { token, seconds: TTL[kind] / 1000 };
}

export const readSession = async (db, token, kind) => db.prepare(`SELECT s.discord_id AS discordId, l.member FROM sessions s
  JOIN links l ON l.discord_id = s.discord_id WHERE s.hash = ? AND s.kind = ? AND s.expires > ?`)
  .bind(await hash(token), kind, Date.now()).first();
