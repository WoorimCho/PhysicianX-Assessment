// One place that knows the file's shape.
//
// jobs.json is { description, jobs: [...] }, not a bare array. Spreading that
// assumption across every call site is how you get the same bug three times.

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Job } from './match';

export function loadJobs(file = path.join(process.cwd(), 'data', 'jobs.json')): Job[] {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(raw) ? raw : raw.jobs;
}
