import type { Request, Response } from "express";
import { broadcast } from "../../../broadcaster";
import * as session from "../../../session";
import { parseSessionName } from "../../shared";

/** Rename the active session; overlays get the new name in a roster broadcast. */
export default function handler(req: Request, res: Response) {
  const s = session.getSession();
  if (!s) {
    res.status(400).json({ error: "no active session" });
    return;
  }

  const parsed = parseSessionName((req.body as { name?: unknown }).name);
  if ("error" in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  session.setName(parsed.name);
  broadcast({ type: "roster", session: s, roster: s.roster });
  res.json({ ok: true, name: parsed.name });
}
