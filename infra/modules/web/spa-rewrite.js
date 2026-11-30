// CloudFront Function (viewer request). Client-side routes such as /chemical/180 have no file
// extension; serve the app shell for them. Files (/main-ABC.js) and the API pass through.
function handler(event) {
  var request = event.request;
  var uri = request.uri;
  if (uri.indexOf('/api/') === 0) return request;
  var last = uri.substring(uri.lastIndexOf('/') + 1);
  if (last.indexOf('.') === -1) request.uri = '/index.html';
  return request;
}
