import type { Request, Response } from "express";
import { sendMessage } from "../../messages";

/** Race-director message to one, several or all drivers, over their `/driver` sockets. */
export default function handler(req: Request, res: Response) {
  const result = sendMessage((req.body ?? {}) as Record<string, unknown>);
  if ("error" in result) {
    res.status(400).json({ ok: false, error: result.error });
    return;
  }
  res.json({ ok: true, ...result });
}
