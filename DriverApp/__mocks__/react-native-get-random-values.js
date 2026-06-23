global.crypto = global.crypto || {};

if (!global.crypto.getRandomValues) {
  global.crypto.getRandomValues = (array) => {
    for (let index = 0; index < array.length; index += 1) {
      array[index] = Math.floor(Math.random() * 256);
    }
    return array;
  };
}
