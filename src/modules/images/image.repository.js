import { ImageAsset } from "./image.model.js";

export function createImageAsset(asset) {
  return ImageAsset.create(asset);
}

export function findImageById(imageId, userId) {
  return ImageAsset.findOne({ _id: imageId, userId }).select("+data");
}

export function findImageByClientMessage(userId, sha256, clientMessageId) {
  return ImageAsset.findOne({
    userId,
    sha256,
    "metadata.clientMessageId": clientMessageId
  });
}

export function findImagesByIds(imageIds, userId) {
  return ImageAsset.find({
    _id: { $in: imageIds },
    userId
  }).select("+data");
}

export function linkImagesToMessage(userId, imageIds, conversationId, messageId) {
  if (!imageIds.length) return Promise.resolve({ modifiedCount: 0 });

  return ImageAsset.updateMany({
    _id: { $in: imageIds },
    userId
  }, {
    $set: {
      conversationId,
      "metadata.messageId": messageId.toString()
    }
  });
}

export function listUserImages(userId, { limit = 50, kind } = {}) {
  const filter = { userId };

  if (kind) {
    filter.kind = kind;
  }

  return ImageAsset.find(filter)
    .sort({ createdAt: -1 })
    .limit(limit);
}

export function saveImageAsset(asset) {
  return asset.save();
}
