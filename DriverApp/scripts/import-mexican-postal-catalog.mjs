import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';

// Input: unzipped MX.txt from https://download.geonames.org/export/zip/MX.zip.
// GeoNames postal data is CC BY 4.0. Do not use the restricted SEPOMEX TXT here.
const source = readFileSync(resolve(process.argv[2]));
const names = ['Aguascalientes','Baja California','Baja California Sur','Campeche','Coahuila','Colima','Chiapas','Chihuahua','Ciudad de México','Durango','Guanajuato','Guerrero','Hidalgo','Jalisco','Estado de México','Michoacán','Morelos','Nayarit','Nuevo León','Oaxaca','Puebla','Querétaro','Quintana Roo','San Luis Potosí','Sinaloa','Sonora','Tabasco','Tamaulipas','Tlaxcala','Veracruz','Yucatán','Zacatecas'];
const iso = 'AGU BCN BCS CAM COA COL CHP CHH CMX DUR GUA GRO HID JAL MEX MIC MOR NAY NLE OAX PUE QUE ROO SLP SIN SON TAB TAM TLA VER YUC ZAC'.split(' ');
const places = [];
const placeIds = new Map();
const codes = {};
let rows = 0;
for (const line of source.toString('utf8').split(/\r?\n/)) {
  if (!line.trim()) continue;
  const fields = line.split('\t');
  const [country, postalCode, colony, , stateId, municipality, , city] = fields;
  const stateIndex = Number(stateId) - 1;
  if (country !== 'MX' || !/^\d{5}$/.test(postalCode) || !colony || !names[stateIndex] || !municipality) throw Error('Unexpected GeoNames record');
  const place = [iso[stateIndex], names[stateIndex], municipality, city || municipality];
  const key = JSON.stringify(place);
  if (!placeIds.has(key)) { placeIds.set(key, places.length); places.push(place); }
  const id = placeIds.get(key);
  const groups = codes[postalCode] ??= [];
  let group = groups.find(item => item[0] === id);
  if (!group) { group = [id, []]; groups.push(group); }
  if (!group[1].includes(colony)) group[1].push(colony);
  rows++;
}
for (const groups of Object.values(codes)) for (const group of groups) group[1].sort((a,b) => a.localeCompare(b,'es'));
if (Object.keys(codes).length < 25000 || places.length < 2000 || new Set(places.map(place => place[0])).size !== 32) throw Error('Incomplete national catalog');
const directory = resolve('src/data/postal');
mkdirSync(directory, {recursive: true});
const catalog = {places, codes};
const json = JSON.stringify(catalog);
writeFileSync(resolve(directory,'mexico.json'), json + '\n');
writeFileSync(resolve(directory,'source.json'), JSON.stringify({provider:'GeoNames',source:'https://download.geonames.org/export/zip/MX.zip',license:'CC BY 4.0',attribution:'Postal data © GeoNames, https://www.geonames.org/',downloadedAt:new Date().toISOString(),sourceSha256:createHash('sha256').update(source).digest('hex'),records:rows,postalCodes:Object.keys(codes).length,places:places.length},null,2)+'\n');
console.log(JSON.stringify({records:rows,postalCodes:Object.keys(codes).length,places:places.length,bytes:Buffer.byteLength(json)}));
