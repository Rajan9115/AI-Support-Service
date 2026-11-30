import { randomBytes, randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

declare module "express-serve-static-core" {
  interface Request {
    requestId: string;
    traceId?: string;
  }
}

const REQUEST_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;
const TRACEPARENT_PATTERN = /^00-[a-f0-9]{32}-[a-f0-9]{16}-[a-f0-9]{2}$/;

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header("x-request-id");
  const requestId =
    typeof incoming === "string" && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();

  const incomingTraceparent = req.header("traceparent");
  let traceId: string;
  let responseTraceparent: string;
  if (typeof incomingTraceparent === "string" && TRACEPARENT_PATTERN.test(incomingTraceparent)) {
    traceId = incomingTraceparent.slice(3, 35);
    responseTraceparent = incomingTraceparent;
  } else {
    traceId = randomBytes(16).toString("hex");
    const spanId = randomBytes(8).toString("hex");
    responseTraceparent = `00-${traceId}-${spanId}-01`;
  }

  req.requestId = requestId;
  req.traceId = traceId;
  res.setHeader("X-Request-Id", requestId);
  res.setHeader("traceparent", responseTraceparent);
  next();
}
