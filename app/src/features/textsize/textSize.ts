const STORAGE_KEY = 'velum-text-size';

export function isLargeText(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'large';
  } catch {
    return false;
  }
}

export function applyTextSize(large: boolean): void {
  if (large) {
    document.documentElement.dataset.textSize = 'large';
  } else {
    delete document.documentElement.dataset.textSize;
  }
}

export function saveTextSize(large: boolean): void {
  applyTextSize(large);
  try {
    localStorage.setItem(STORAGE_KEY, large ? 'large' : 'normal');
  } catch {
    // Private browsing: the choice lasts until the page is closed.
  }
}
