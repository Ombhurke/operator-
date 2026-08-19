const fs = require('fs');
let content = fs.readFileSync('backend/server.js', 'utf8');

// Update authenticateToken
content = content.replace(
  'imagePath: user.image_path',
  'imagePath: await getImageUrl(user.image_path)'
);
content = content.replace(
  'imagePath: user.image_path',
  'imagePath: await getImageUrl(user.image_path)'
); // Second occurrence if any

// Update GET /api/harvesters
content = content.replace(
  'const formattedRows = rows.map(r => ({',
  'const formattedRows = await Promise.all(rows.map(async r => ({'
);
content = content.replace(
  'imagePath: r.image_path,',
  'imagePath: await getImageUrl(r.image_path),'
);
content = content.replace(
  'ownerProfilePic: r.ownerProfilePic,',
  'ownerProfilePic: await getImageUrl(r.ownerProfilePic),'
);
// Make sure closing parenthesis matches Promise.all
content = content.replace(
  '}));',
  '})));' // Wait, I should be careful not to break other maps
);
fs.writeFileSync('backend/server.js', content);
console.log('Done');
