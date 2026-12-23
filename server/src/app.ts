import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { env } from "./config/env.js";
import { authRouter } from "./routes/auth.routes.js";
import { membersRouter } from "./routes/members.routes.js";
import { groupsRouter } from "./routes/groups.routes.js";
import { eventsRouter } from "./routes/events.routes.js";
import { financeRouter } from "./routes/finance.routes.js";
import { liturgyRouter } from "./routes/liturgy.routes.js";
import { notificationsRouter } from "./routes/notifications.routes.js";
import { adminRouter } from "./routes/admin.routes.js";
import { uploadsRouter, serveThemeImage } from "./routes/uploads.routes.js";
import { sermonMaterialsRouter } from "./routes/sermonMaterials.routes.js";
import { mediaDocumentsRouter } from "./routes/mediaDocuments.routes.js";
import { emailRouter } from "./routes/email.routes.js";
import { smsRouter } from "./routes/sms.routes.js";
import { servicesRouter } from "./routes/services.routes.js";
import { errorHandler } from "./middleware/errorHandler.js";

export function createApp() {
  const app = express();

  // The frontend (Vite, port 8080) and this API (port 4000) are different origins,
  // and member/theme photos are loaded via plain <img src> tags — helmet's default
  // same-origin Cross-Origin-Resource-Policy would block that, so relax it here.
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  // CORS_ORIGIN is a comma-separated list so both localhost (desktop dev) and a LAN IP
  // (viewing the app from a phone/tablet on the same network) can be allowed at once.
  const allowedOrigins = env.CORS_ORIGIN.split(",").map((o) => o.trim()).filter(Boolean);
  app.use(cors({ origin: allowedOrigins, credentials: true }));
  // Member bulk import sends up to 1000 rows in one JSON body, so allow 1 MB.
  app.use(express.json({ limit: "1mb" }));
  if (process.env.NODE_ENV !== "test") app.use(morgan("dev"));

  app.get("/api/health", (_req, res) => res.json({ ok: true }));
  app.use("/api/auth", authRouter);
  app.use("/api/members", membersRouter);
  app.use("/api/groups", groupsRouter);
  app.use("/api/events", eventsRouter);
  app.use("/api/finance", financeRouter);
  app.use("/api/liturgy", liturgyRouter);
  app.use("/api/notifications", notificationsRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/uploads", uploadsRouter);
  app.use("/api/sermon-materials", sermonMaterialsRouter);
  app.use("/api/media-documents", mediaDocumentsRouter);
  app.use("/api/email", emailRouter);
  app.use("/api/sms", smsRouter);
  app.use("/api/services", servicesRouter);
  app.get("/uploads/theme-images/:filename", serveThemeImage);

  app.use((_req, res) => res.status(404).json({ error: "Not found" }));
  app.use(errorHandler);

  return app;
}
