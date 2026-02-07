import { NextResponse } from "next/server";
import { ingestRepo } from "@/lib/github";
import { setRepo } from "@/lib/store";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const repoUrl = typeof body.repoUrl === "string" ? body.repoUrl.trim() : "";
    if (!repoUrl) {
      return NextResponse.json(
        { error: "Missing or invalid repoUrl" },
        { status: 400 }
      );
    }

    const result = await ingestRepo(repoUrl);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: 400 }
      );
    }

    setRepo({
      repoUrl,
      repoName: result.repoName,
      files: result.files,
      ingestedAt: Date.now(),
    });

    return NextResponse.json({
      ok: true,
      repoName: result.repoName,
      fileCount: result.files.length,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json(
      { error: message },
      { status: 500 }
    );
  }
}
