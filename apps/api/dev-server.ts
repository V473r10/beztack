/**
 * Says that this is `nitro dev`, where missing payment and email credentials do
 * not stop the start (`@beztack/env/credentials`). `nitro.config.ts` imports it
 * before `./env`, and Nitro's development worker inherits it. A build and a
 * built server never get it from here.
 */
if (process.argv[2] === "dev") {
  process.env.BEZTACK_DEV_SERVER = "true";
}
