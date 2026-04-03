const { execSync } = require('child_process');
try {
  execSync('npx tsc -p tsconfig.json', { stdio: 'pipe' });
  console.log("No TypeScript errors!");
} catch (e) {
  console.log("TS Errors found:");
  console.log(e.stdout.toString());
}
