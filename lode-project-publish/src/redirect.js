const destination = document.querySelector('main a');
if (destination) location.replace(destination.href + location.search + location.hash);
