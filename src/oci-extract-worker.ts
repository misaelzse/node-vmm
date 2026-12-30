import { json } from "node:stream/consumers";
import { extractOciImageToDir, type PulledOciImage } from "./oci.js";

// mkfs.ext4 -d copies staging modes verbatim. A restrictive host umask
// would otherwise leave even /usr/bin and shared libraries private.
// Only this short-lived child changes its umask, inside a private staging
// directory. The usual OCI type, size, link and set-ID checks still apply.
const image = await json(process.stdin) as PulledOciImage;
process.umask(0);
await extractOciImageToDir(image, process.argv[2], { sync: true });
