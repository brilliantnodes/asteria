// The devices that open an account which signs with a fingerprint or a face.
import { useState } from "preact/hooks";
import { askToJoin, deviceNames, letIn, removeDevice } from "../../lib/passkey.js";
import { NAME } from "../brand.js";
import { roleName } from "../format.js";
import { Answer } from "./signature.jsx";

const MOST = 5; // the contract allows no more

export function Devices({ desk, seat }) {
  const { deployment } = desk;
  const person = desk.people[seat];
  const { passkeys } = person;
  const names = deviceNames(passkeys);
  const [guest, setGuest] = useState(null); // a device that asked to join
  const id = `devices-${seat}`;
  const act = (task) => desk.run(id, seat, task);

  const ask = () => act(async () => {
    setGuest(await askToJoin(deployment, person, NAME));
    return { text: "The new device has signed. One that opens the account already has to let it in." };
  });
  const welcome = () => act(async () => {
    const { hash, person: now } = await letIn(deployment, person, guest);
    desk.changeDevices(seat, now);
    setGuest(null);
    return { hash, did: "Added a device to the account", text: "Now each of these devices can sign alone." };
  });
  const remove = (lost) => act(async () => {
    const { hash, person: now } = await removeDevice(deployment, person, lost);
    desk.changeDevices(seat, now);
    setGuest(null); // its answer was for the account as it was before
    return { hash, did: "Removed a device from the account", text: "That device can no longer sign for this account." };
  });

  return (
    <section class="sheet" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Your devices</h2>
      <p class="about">The {roleName(seat).toLowerCase()}'s account opens with a fingerprint, a face or a screen lock. This page never sees the key.</p>
      <ol class="devices">
        {passkeys.map((passkey, i) => (
          <li key={passkey.id}>
            <span>{names[i]}</span>
            {passkeys.length > 1 && <button type="button" class="quiet" disabled={Boolean(desk.busy)} onClick={() => remove(passkey)}>Lost, remove it</button>}
          </li>
        ))}
      </ol>
      {passkeys.length === 1 && !guest && <p>With one device, losing it loses the account. Add a second one, such as your phone or a security key.</p>}
      {guest
        ? <p><button type="button" disabled={Boolean(desk.busy)} onClick={welcome}>Let the new device in</button></p>
        : passkeys.length < MOST && <p><button type="button" class={passkeys.length > 1 ? "quiet" : ""} disabled={Boolean(desk.busy)} onClick={ask}>Add another device</button></p>}
      <Answer desk={desk} id={id} />
    </section>
  );
}
