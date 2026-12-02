const REQUIRED_IMAGES = {
  heroes: ['img', 'art'],
  effects: ['img'],
  equipment: ['img'],
  talents: ['img'],
  lords: ['img', 'art'],
};

export function validateCardImages(cards, fileExists) {
  const problems = [];
  for (const [section, fields] of Object.entries(REQUIRED_IMAGES)) {
    const records = cards?.[section];
    if (!Array.isArray(records)) {
      problems.push(`${section}: 必须是数组`);
      continue;
    }
    records.forEach((card, index) => {
      const label = `${section}[${index}] ${card?.name || card?.id || '(unknown)'}`;
      for (const field of fields) {
        const image = card?.[field];
        if (typeof image !== 'string' || image.trim().length === 0) {
          problems.push(`${label}.${field}: 图片路径为空`);
        } else if (!fileExists(image)) {
          problems.push(`${label}.${field}: 缺文件 ${image}`);
        }
      }
    });
  }
  return problems;
}
