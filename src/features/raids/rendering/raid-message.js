const { renderRaidEmbeds } = require('./raid-embed-renderer');
const { renderRaidComponents } = require('./raid-component-renderer');
const { createRaidImageSpacer } = require('./raid-image-spacer');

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
    if (message) {
      payload.attachments = attachments
        .filter((attachment) => attachment.name !== spacer.name)
        .map((attachment) => ({ id: attachment.id }));
    }
  }
  return payload;
}

module.exports = { buildRaidMessagePayload };
