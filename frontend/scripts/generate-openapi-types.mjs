import { execSync } from 'node:child_process';
import { writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const SWAGGER_URL = process.env.OPENAPI_SOURCE_URL || 'http://localhost:3010/swagger-json';
const SWAGGER_SECRET = process.env.SWAGGER_SECRET;
const specPath = join(process.cwd(), 'src', 'types', 'openapi.spec.json');
const outputPath = join(process.cwd(), 'src', 'types', 'openapi.generated.ts');

async function main() {
  if (!SWAGGER_SECRET) {
    throw new Error('SWAGGER_SECRET is required to generate OpenAPI types');
  }

  const response = await fetch(SWAGGER_URL, {
    headers: {
      'x-internal-proxy-secret': SWAGGER_SECRET,
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch OpenAPI spec (${response.status} ${response.statusText}) from ${SWAGGER_URL}`);
  }

  const text = await response.text();
  writeFileSync(specPath, text, 'utf8');

  try {
    execSync(`npx openapi-typescript "${specPath}" -o "${outputPath}"`, {
      stdio: 'inherit',
    });
  } finally {
    unlinkSync(specPath);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
