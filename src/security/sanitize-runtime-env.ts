import { sanitizeSensitiveEnvironment } from './environment.js';

// This side-effect module is imported first by every production Host entrypoint.
sanitizeSensitiveEnvironment();
