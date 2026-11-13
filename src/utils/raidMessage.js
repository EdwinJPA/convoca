const { renderRaidEmbeds, renderRaidComponents } = require('./raidRender');
const { createRaidImageSpacer } = require('./raidImageSpacer');

/**
 * Payload común para publicar y actualizar raids. Cada página lleva una imagen
 * que fija su ancho; el banner, si existe, sigue estando solo en la última.
 * Reutilizamos el adjunto del mensaje por nombre, sin depender de URLs CDN
 * guardadas. Los raids antiguos reciben el separador en su siguiente edición.
 */
function buildRaidMessagePayload(raid, state = raid, message = null) {
  const embeds = renderRaidEmbeds(raid, state);
  const payload = { embeds, components: renderRaidComponents(raid, state) };
  const spacer = createRaidImageSpacer({
    eventId: raid.eventId,
    imageUrl: raid.image,
    embedCount: embeds.length,
  });
  if (!spacer) return payload;

  for (const [index, embed] of embeds.entries()) {
    if (index !== embeds.length - 1 || !raid.image) embed.setImage(spacer.url);
  }

  const attachments = Array.from(message?.attachments?.values() || []);
  const existing = attachments.find((attachment) => attachment.name === spacer.name
    && attachment.width === spacer.width && attachment.height === 1);
  if (!existing) {
    payload.files = [{ attachment: spacer.attachment, name: spacer.name }];
    // Al enviar archivos nuevos, Discord requiere indicar los adjuntos previos
    // que se conservan. Sustituir el separador no debe borrar otros archivos.
    if (message) {
      payload.attachments = attachments
        .filter((attachment) => attachment.name !== spacer.name)
        .map((attachment) => ({ id: attachment.id }));
    }
  }
  return payload;
}

module.exports = { buildRaidMessagePayload };
