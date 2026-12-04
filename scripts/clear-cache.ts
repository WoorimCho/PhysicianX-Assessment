// Deletes every cached profile.
//
// Each cache file is a person: name, email, phone, location, licences,
// immigration status. "Delete my data" should be one command, not a hunt through
// a hidden directory, and the fact that this script has to exist is the clearest
// argument that a content-hash file cache is a development tool rather than a
// place real physician data should ever live.
//
//   npm run cache:clear

import * as fs from 'node:fs';

const DIR = '.cache';

if (!fs.existsSync(DIR)) {
  console.log('No cache directory. Nothing to delete.');
  process.exit(0);
}

const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json'));
for (const f of files) fs.unlinkSync(`${DIR}/${f}`);

console.log(`Deleted ${files.length} cached profile${files.length === 1 ? '' : 's'}.`);
console.log('The next upload of each CV will cost a request against the daily quota.');
