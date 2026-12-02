import type { NextFunction, Request, Response } from "express";
import { getScopeContext, type ScopeContext } from "../services/scope.service.js";
import { asyncHandler } from "./errorHandler.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      scope?: ScopeContext;
    }
  }
}

export const attachScope = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  req.scope = await getScopeContext(req.user!);
  next();
});
