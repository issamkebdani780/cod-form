import prisma from "../db.server";

// Public link to a photo a customer attached to an order (custom field "Image upload").
// The token is random and cannot be guessed; only JPEG, PNG and WEBP are ever stored.
export const loader = async ({ params }) => {
  const upload = await prisma.upload.findUnique({
    where: { token: String(params.token || "") },
  });
  if (!upload) return new Response("Not found", { status: 404 });

  return new Response(upload.data, {
    headers: {
      "Content-Type": upload.mime,
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=86400",
    },
  });
};