import { adminProcedure, createTRPCRouter } from "@/server/api/trpc";
import { sendWhatsAppMessage } from "@/server/whatsapp";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

export const notificationRouter = createTRPCRouter({
  sendWhatsAppMessage: adminProcedure
    .input(
      z.object({
        body: z.string(),
        phone: z.string().min(11),
      }),
    )
    .mutation(async ({ input }) => {
      try {
        return await sendWhatsAppMessage(input);
      } catch (error) {
        console.error("Error sending message:", error);
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Erro ao enviar mensagem WhatsApp.",
          cause: error,
        });
      }
    }),
});
