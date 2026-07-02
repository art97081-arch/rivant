export function GET() {
  return Response.json({
    status: "ok",
    service: "rivant",
    mode: "frontend-mock-mvp",
    timestamp: new Date().toISOString(),
  });
}
