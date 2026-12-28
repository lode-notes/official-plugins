(() => {
  const banner = document.querySelector('main > [data-review-due]');
  if (!banner) return;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  banner.hidden = new Date(`${banner.dataset.reviewDue}T00:00:00`) >= today;
})();
