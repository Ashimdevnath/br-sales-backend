import { Request, Response } from 'express';
import { execFile } from 'child_process';
import path from 'path';
import fs from 'fs';

// Splits a postgres:// URL by hand. The password may contain unencoded '@', ':' or '/'
// characters (which break pg_dump's own URL parsing), so the LAST '@' separates credentials from host.
function parseDatabaseUrl(url: string) {
  const m = /^postgres(?:ql)?:\/\/([^:/]+):(.*)@([^@/:]+)(?::(\d+))?\/([^?]+)/.exec(url);
  if (!m) return null;
  let password = m[2];
  try {
    password = decodeURIComponent(password);
  } catch {
    // keep the raw password if it is not percent-encoded
  }
  return { user: decodeURIComponent(m[1]), password, host: m[3], port: m[4] || '5432', database: m[5] };
}

export const downloadDatabase = (req: Request, res: Response) => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    return res.status(500).json({ error: 'DATABASE_URL is not set' });
  }

  const db = parseDatabaseUrl(databaseUrl);
  if (!db) {
    return res.status(500).json({ error: 'DATABASE_URL has an unsupported format' });
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `backup-${timestamp}.sql`;
  const filePath = path.join(process.cwd(), fileName);

  // Use pg_dump to create the backup (no shell involved; password goes through the environment)
  execFile(
    'pg_dump',
    ['-h', db.host, '-p', db.port, '-U', db.user, '-d', db.database, '-f', filePath],
    { env: { ...process.env, PGPASSWORD: db.password } },
    (error, _stdout, stderr) => {
      if (error) {
        console.error('Error during backup:', stderr || error);
        fs.unlink(filePath, () => undefined);
        return res.status(500).json({ error: 'Failed to create database backup' });
      }

      res.download(filePath, fileName, (err) => {
        if (err) {
          console.error('Error sending file:', err);
        }
        // Delete the file after it is downloaded to save space
        fs.unlink(filePath, (unlinkErr) => {
          if (unlinkErr) {
            console.error('Error deleting backup file:', unlinkErr);
          }
        });
      });
    }
  );
};
