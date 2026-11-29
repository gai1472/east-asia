const fs = require('fs');

const content = fs.readFileSync('src/data/recipes.ts', 'utf8');
const urls = content.match(/https?:\/\/[^'"`\s\)]+/g) || [];
console.log('Total URLs found:', urls.length);
urls.forEach((u, i) => console.log(`${i+1}: ${u}`));
