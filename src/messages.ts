import { v4 as uuidv4 } from "uuid";
import WebSocket from "ws";
import * as drivers from "./drivers";
import * as session from "./session";
import type { DriverMessage, DriverMessageFrame, MessageLevel } from "./types";

export const MESSAGE_LEVELS: MessageLevel[] = ["info", "warning", "penalty"];
export const MAX_MESSAGE_LENGTH = 200;

export interface SendResult {
  message: DriverMessage;
  delivered: number[];
  offline: number[];
}

/**
 * Validate a `POST /messages` body and send the message to each target
 * driver's `/driver` WebSocket. Returns the 400 message on bad input.
 * Drivers without an open socket (disconnected, mock) are reported offline;
 * nothing is queued for them.
 */
export function sendMessage(input: {
  level?: unknown;
  body?: unknown;
  to?: unknown;
}): SendResult | { error: string } {
  const s = session.getSession();
  if (!s) return { error: "no active session" };

  const { level, body, to } = input;

  if (typeof level !== "string" || !MESSAGE_LEVELS.includes(level as MessageLevel)) {
    return { error: `level must be one of: ${MESSAGE_LEVELS.join(", ")}` };
  }

  if (typeof body !== "string") return { error: "body must be a string" };
  const text = body.trim();
  if (text.length === 0) return { error: "body must not be empty" };
  if (text.length > MAX_MESSAGE_LENGTH) {
    return { error: `body must be at most ${MAX_MESSAGE_LENGTH} characters` };
  }

  const rosterIds = s.roster.map((entry) => entry.id);
  let targets: number[];
  if (to === "all") {
    targets = rosterIds;
  } else if (
    Array.isArray(to) &&
    to.length > 0 &&
    to.every((id) => typeof id === "number" && Number.isInteger(id))
  ) {
    const unknown = (to as number[]).filter((id) => !rosterIds.includes(id));
    if (unknown.length > 0) {
      return { error: `driver ID(s) not in session roster: ${unknown.join(", ")}` };
    }
    targets = [...new Set(to as number[])];
  } else {
    return { error: 'to must be "all" or a non-empty array of integer driver IDs' };
  }

  const message: DriverMessage = {
    id: uuidv4(),
    level: level as MessageLevel,
    body: text,
    sentAt: Date.now(),
  };
  const frame: DriverMessageFrame = { type: "message", message };
  const payload = JSON.stringify(frame);

  const byId = new Map(drivers.getAllDrivers().map((d) => [d.id, d]));
  const delivered: number[] = [];
  const offline: number[] = [];

  for (const id of targets) {
    const ws = byId.get(id)?.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      offline.push(id);
      continue;
    }
    try {
      ws.send(payload);
      delivered.push(id);
    } catch (err) {
      console.error(`[message] send failed id=${id}:`, (err as Error).message);
      offline.push(id);
    }
  }

  const target = to === "all" ? "all" : `[${targets.join(",")}]`;
  console.log(
    `[message] ${message.level} → ${target} delivered=[${delivered.join(",")}] offline=[${offline.join(",")}]`,
  );

  return { message, delivered, offline };
}
