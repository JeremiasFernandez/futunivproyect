// Each entry names an exported universe JSON and cover image relative to src/templates/.
// build.mjs embeds both files in index.html so the shipped catalog works offline.
export const templateSources = [{
  title: 'Horóscopo',
  description: 'Doce signos se disputan la Liga Zodiacal y la Copa Horoscopo. Bob Marley dirige, Adele juega de delantera y Michael Jackson defiende.',
  image: 'liga-zodiacal.webp',
  file: 'Horoscopo.json',
}, {
  title: 'AFA soñada',
  description: '¿Cómo sería el fútbol argentino con una Primera de 20 equipos? Jugá fecha a fecha, peleá el ascenso desde la B y descubrí quién se gana un lugar en la Libertadores.',
  image: 'superliga-argentina.webp',
  file: 'afa-sonada.json',
}, {
  title: 'UniChamp Universe',
  description: 'Cuarenta clubes inventados, de los Electro Gatitos al Banco Central, pelean la UniChamp League, sobreviven en la B Universal y buscan la corona en el Campeón de Campeones, la SuperCopa y la Copa Todos.',
  image: 'unichamp.webp',
  file: 'unichamp.json',
}];
export async function loadTemplates() {
  return templateSources.map(item=>({...item,image:'templates/'+item.image,
    loadUniverse:async()=>{
      const response=await fetch('templates/'+item.file);
      if(!response.ok)throw new Error('No se pudo cargar la plantilla.');
      return response.json();
    }}));
}
