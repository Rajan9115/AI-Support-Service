import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

function sha256Buffer(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function runBackupRestoreDrill() {
  const workDir = mkdtempSync(path.join(os.tmpdir(), "resolveai-backup-drill-"));
  const sourceStorageDir = path.join(workDir, "source-storage");
  const backupDir = path.join(workDir, "backup-snapshot");
  const restoreStorageDir = path.join(workDir, "restored-storage");

  try {
    mkdirSync(sourceStorageDir, { recursive: true });
    mkdirSync(backupDir, { recursive: true });
    mkdirSync(restoreStorageDir, { recursive: true });

    // 1. Seed representative multi-tenant dataset & private storage artifact
    const snapshotCollections = {
      organizations: [{ id: "org_drill_1", slug: "drill-org", plan: "pro" }],
      projects: [{ id: "proj_drill_1", organizationId: "org_drill_1", publicId: "proj_pub_drill" }],
      conversations: [
        {
          id: "conv_drill_1",
          organizationId: "org_drill_1",
          projectId: "proj_drill_1",
          status: "resolved",
        },
      ],
    };

    const objectKey = "org_drill_1/kb_1/faq-backup-test.txt";
    const objectPayload = Buffer.from("ResolveAI private knowledge base artifact content.");
    const sourceObjectPath = path.join(sourceStorageDir, objectKey);
    mkdirSync(path.dirname(sourceObjectPath), { recursive: true });
    writeFileSync(sourceObjectPath, objectPayload);

    // 2. Export backup & write checksum manifest
    const collectionsJson = Buffer.from(JSON.stringify(snapshotCollections, null, 2), "utf8");
    const collectionsPath = path.join(backupDir, "collections.json");
    const backedObjectPath = path.join(backupDir, "objects", objectKey);
    mkdirSync(path.dirname(backedObjectPath), { recursive: true });
    writeFileSync(collectionsPath, collectionsJson);
    writeFileSync(backedObjectPath, readFileSync(sourceObjectPath));

    const manifest = {
      createdAt: new Date().toISOString(),
      checksums: {
        "collections.json": sha256Buffer(collectionsJson),
        [`objects/${objectKey}`]: sha256Buffer(readFileSync(backedObjectPath)),
      },
      recordCounts: {
        organizations: snapshotCollections.organizations.length,
        projects: snapshotCollections.projects.length,
        conversations: snapshotCollections.conversations.length,
      },
    };
    writeFileSync(path.join(backupDir, "manifest.json"), JSON.stringify(manifest, null, 2));

    // 3. Simulate restore to clean target & verify checksum + record integrity
    const loadedManifest = JSON.parse(readFileSync(path.join(backupDir, "manifest.json"), "utf8"));
    const restoredCollectionsBuf = readFileSync(path.join(backupDir, "collections.json"));
    assert.equal(
      sha256Buffer(restoredCollectionsBuf),
      loadedManifest.checksums["collections.json"],
      "collections.json checksum mismatch during restore",
    );

    const restoredCollections = JSON.parse(restoredCollectionsBuf.toString("utf8"));
    assert.equal(
      restoredCollections.organizations.length,
      loadedManifest.recordCounts.organizations,
    );
    assert.equal(restoredCollections.projects[0].organizationId, "org_drill_1");

    const restoredObjBuf = readFileSync(path.join(backupDir, "objects", objectKey));
    assert.equal(
      sha256Buffer(restoredObjBuf),
      loadedManifest.checksums[`objects/${objectKey}`],
      "private object checksum mismatch during restore",
    );

    const targetObjPath = path.join(restoreStorageDir, objectKey);
    mkdirSync(path.dirname(targetObjPath), { recursive: true });
    writeFileSync(targetObjPath, restoredObjBuf);
    assert.deepEqual(readFileSync(targetObjPath), objectPayload);

    console.log(
      `[backup-restore-drill] Verified backup checksums and restored ${restoredCollections.conversations.length} conversations + private objects cleanly.`,
    );
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

runBackupRestoreDrill();
