import { missingCredentials, notConfiguredMessage } from "@beztack/env/credentials";
import { defineNitroPlugin } from "nitropack/runtime";

/** Says at the start which features are off. Only `nitro dev` starts with any off. */
export default defineNitroPlugin(() => {
  if (missingCredentials.payments.length > 0) {
    console.warn(notConfiguredMessage("Payments", missingCredentials.payments));
  }
  if (missingCredentials.email.length > 0) {
    console.warn(notConfiguredMessage("Email", missingCredentials.email));
  }
});
