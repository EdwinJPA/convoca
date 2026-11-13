const assert = require('node:assert/strict');
const { Collection } = require('discord.js');
const { buildInitialState, joinSlot, leaveAll } = require('../src/services/raidState');
const { buildRaidMessagePayload } = require('../src/utils/raidMessage');
const { DEFAULT_IMAGE_WIDTH } = require('../src/utils/raidImageSpacer');
const registry = require('../src/services/raidRegistry');

function makeRaid(count = 36, image = null) {
  const template = {
    weapons: Object.fromEntries(Array.from({ length: count }, (_, index) => [
      `g${index}`, {
        displayName: `Arma ${index}`, defaultEmoji: '⚔️', max_players: 1,
        data: [{ name: `Arma ${index}`, units: 1, emoji: '⚔️' }],
      },
    ])),
  };
  return {
    ...buildInitialState({ template, leaderId: 'leader' }),
    eventId: 'WIDTH', status: 'active', title: 'PLAYBOYS', image,
  };
}

function fakeMessage() {
  return {
    id: 'message', attachments: new Collection(), edits: [], uploads: 0,
    async edit(payload) {
      this.edits.push(payload);
      if (payload.attachments) {
        const retained = new Set(payload.attachments.map((item) => item.id));
        this.attachments = this.attachments.filter((item) => retained.has(item.id));
      }
      for (const file of payload.files || []) {
        const id = `upload-${++this.uploads}`;
        this.attachments.set(id, {
          id, name: file.name, width: file.attachment.readUInt32BE(16),
          height: file.attachment.readUInt32BE(20), url: `https://cdn.example.com/${id}?expired=true`,
        });
      }
      return this;
    },
  };
}

function assertWidths(raid, payload, message) {
  const embeds = payload.embeds.map((embed) => embed.toJSON());
  assert.ok(embeds.length > 1);
  for (const [index, embed] of embeds.entries()) {
    if (raid.image && index === embeds.length - 1) {
      assert.equal(embed.image.url, raid.image);
    } else {
      assert.equal(embed.image.url, 'attachment://raid-WIDTH-spacer.png');
      const attachment = message.attachments.find((item) => item.name === 'raid-WIDTH-spacer.png');
      assert.ok(attachment, 'la imagen de ancho debe existir en el mensaje editado');
      assert.equal(attachment.width, raid.image ? 720 : DEFAULT_IMAGE_WIDTH);
      assert.equal(attachment.height, 1);
    }
  }
  return embeds;
}

(async () => {
  for (const count of [36, 52]) {
    for (const image of [null, 'https://example.com/banner.png?width=720']) {
      const raid = makeRaid(count, image);
      const message = fakeMessage();
      // Publicación: todos los embeds reciben su ancho desde el primer envío.
      const initial = buildRaidMessagePayload(raid);
      await message.edit(initial);
      const original = assertWidths(raid, initial, message);
      if (count === 52) assert.equal(original.length, 3);
      registry.register({ raidId: raid.eventId, raid, message });
      try {
        // Entrar/salir en la primera, segunda y última página no cambia el ancho.
        for (const index of [0, 25, count - 1]) {
          const userId = `user-${index}`;
          joinSlot(raid, raid.slots[index].slotId, { userId, username: userId });
          assert.equal(await registry.renderAndEdit(raid.eventId), true);
          const joined = assertWidths(raid, message.edits.at(-1), message);
          assert.equal(joined.length, original.length);
          assert.ok(joined.some((embed) => embed.fields.some((field) => field.value.includes(`<@${userId}>`))));
          leaveAll(raid, userId);
          assert.equal(await registry.renderAndEdit(raid.eventId), true);
          assertWidths(raid, message.edits.at(-1), message);
        }
        assert.equal(message.uploads, 1, 'las inscripciones no deben volver a subir el separador');

        // Tras reiniciar no se necesita una URL persistida ni un archivo en memoria.
        registry.unregister(raid.eventId);
        registry.register({ raidId: raid.eventId, raid: structuredClone(raid), message });
        assert.equal(await registry.renderAndEdit(raid.eventId), true);
        assertWidths(raid, message.edits.at(-1), message);
        assert.equal(message.uploads, 1);
      } finally {
        registry.unregister(raid.eventId);
      }
    }
  }

  // Raids anteriores al arreglo y reintentos de una subida fallida.
  const legacy = makeRaid();
  legacy.imageSpacerUrl = 'https://cdn.example.com/old-spacer.png?expired=true';
  const message = fakeMessage();
  message.attachments.set('banner', { id: 'banner', name: 'banner.png', width: 1920, height: 640 });
  const failedAttempt = buildRaidMessagePayload(legacy, legacy, message);
  assert.ok(failedAttempt.files);
  const retry = buildRaidMessagePayload(legacy, legacy, message);
  assert.ok(retry.files, 'una edición fallida no debe marcar el archivo como subido');
  await message.edit(retry);
  assertWidths(legacy, retry, message);
  assert.ok(message.attachments.has('banner'), 'se borró un adjunto ajeno al separador');

  // Cambiar el banner reemplaza el separador sin acumular archivos del mismo nombre.
  legacy.image = 'https://example.com/banner.png?width=720';
  const changed = buildRaidMessagePayload(legacy, legacy, message);
  await message.edit(changed);
  assertWidths(legacy, changed, message);
  assert.equal(message.attachments.filter((item) => item.name.endsWith('-spacer.png')).size, 1);
  assert.ok(message.attachments.has('banner'));
  legacy.image = null;
  const removed = buildRaidMessagePayload(legacy, legacy, message);
  await message.edit(removed);
  assertWidths(legacy, removed, message);

  // Pasar de una página a dos también prepara el adjunto en la actualización.
  const growing = makeRaid(18);
  const growingMessage = fakeMessage();
  const single = buildRaidMessagePayload(growing);
  assert.equal(single.embeds.length, 1);
  assert.equal(single.files, undefined);
  growing.waitlist.push({ userId: 'waiting', username: 'Waiting' });
  const paginated = buildRaidMessagePayload(growing, growing, growingMessage);
  await growingMessage.edit(paginated);
  assertWidths(growing, paginated, growingMessage);

  console.log('Raid embed width: publicación, inscripciones, salidas, reinicios, reintentos y cambios de imagen OK.');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
