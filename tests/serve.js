// npm start: the app on http://localhost:8080, the way GitHub Pages serves it
const { serve } = require('./harness.js');
serve(undefined, process.env.PORT || 8080).then(s => console.log('Capture is on ' + s.url));
