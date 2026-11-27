export function formatDisplayName(value) {
  const name = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!name) return '';

  const words = name.split(' ');
  if (words.length % 2 === 0) {
    const midpoint = words.length / 2;
    const firstHalf = words.slice(0, midpoint);
    const secondHalf = words.slice(midpoint);
    if (firstHalf.join(' ').toLocaleLowerCase() === secondHalf.join(' ').toLocaleLowerCase()) {
      return firstHalf.join(' ');
    }
  }

  return name;
}

export function formatPrincipalAccountName(value) {
  const name = formatDisplayName(value);
  if (/^(?:principal\s+)?(?:super\s+)?administrator$/i.test(name)) {
    return 'Principal';
  }
  return name;
}
