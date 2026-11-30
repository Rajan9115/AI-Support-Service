import type { Server as HttpServer } from "node:http";
import type { Logger } from "pino";
import { Server as SocketIOServer } from "socket.io";
import { verifyAccessToken, verifyRuntimeToken } from "../../security/crypto.js";

export interface RealtimeMessageEvent {
  organizationId: string;
  projectId: string;
  conversationId: string;
  messageId: string;
  senderType: string;
  content: string;
  createdAt: Date;
}

export interface RealtimeConversationEvent {
  organizationId: string;
  projectId: string;
  conversationId: string;
  status: string;
}

export interface RealtimeEmitter {
  emitNewMessage(event: RealtimeMessageEvent): void;
  emitConversationUpdated(event: RealtimeConversationEvent): void;
  close(): Promise<void>;
}

export const noopRealtimeEmitter: RealtimeEmitter = {
  emitNewMessage() {},
  emitConversationUpdated() {},
  async close() {},
};

export function createSocketIoRealtime(params: {
  httpServer: HttpServer;
  allowedOrigins: string[];
  sessionSecret: string;
  resolveUserOrgId: (userId: string) => Promise<string | null>;
  logger: Logger;
}): RealtimeEmitter {
  const io = new SocketIOServer(params.httpServer, {
    cors: {
      origin: params.allowedOrigins,
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    const token =
      typeof socket.handshake.auth?.token === "string" ? socket.handshake.auth.token : undefined;
    if (!token) {
      next(new Error("Authentication required"));
      return;
    }

    const runtimeClaims = await verifyRuntimeToken(token, params.sessionSecret);
    if (runtimeClaims) {
      socket.data.organizationId = runtimeClaims.organizationId;
      socket.data.projectId = runtimeClaims.projectId;
      next();
      return;
    }

    const userClaims = await verifyAccessToken(token, params.sessionSecret);
    if (userClaims) {
      const orgId = await params.resolveUserOrgId(userClaims.sub);
      if (orgId) {
        socket.data.organizationId = orgId;
        next();
        return;
      }
    }

    next(new Error("Invalid token"));
  });

  io.on("connection", (socket) => {
    const orgId = socket.data.organizationId as string | undefined;
    if (orgId) {
      void socket.join(`org:${orgId}`);
    }

    socket.on("join_conversation", (conversationId: unknown) => {
      if (typeof conversationId === "string" && orgId) {
        void socket.join(`conv:${orgId}:${conversationId}`);
      }
    });
  });

  params.logger.info("Socket.IO realtime server attached");

  return {
    emitNewMessage(event) {
      io.to(`org:${event.organizationId}`)
        .to(`conv:${event.organizationId}:${event.conversationId}`)
        .emit("conversation:message", event);
    },
    emitConversationUpdated(event) {
      io.to(`org:${event.organizationId}`)
        .to(`conv:${event.organizationId}:${event.conversationId}`)
        .emit("conversation:updated", event);
    },
    async close() {
      await io.close();
    },
  };
}
