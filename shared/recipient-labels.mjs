// Presentation only. Names and imported identifiers remain unchanged.
function code(id) {
  let n=0;
  for(const char of id)n=(Math.imul(n,31)+char.codePointAt(0))>>>0;
  return String(n).padStart(10,'0');
}

export function recipientLabels(people) {
  const groups=new Map(),labels=new Map();
  for(const person of people) {
    const name=person.name.normalize('NFC').replace(/\s/g,'');
    const group=groups.get(name)??[];
    group.push(person);
    groups.set(name,group);
  }
  for(const group of groups.values()) {
    if(group.length<2)continue;
    const years=new Map();
    for(const person of group) {
      const year=/^[1-9]\d{3}/.exec(person.birthDate??person.birth_date??'')?.[0]??'';
      const ids=years.get(year)??[];
      ids.push(person.id);
      years.set(year,ids);
    }
    for(const [year,ids] of years) {
      if(year&&ids.length===1){labels.set(ids[0],year);continue;}
      const codes=ids.map(code);
      let width=4;
      while(width<10&&new Set(codes.map(c=>c.slice(-width))).size<ids.length)width++;
      const sorted=[...ids].sort();
      ids.forEach((id,i)=>{
        const suffix=codes.indexOf(codes[i])===codes.lastIndexOf(codes[i])?'':'-'+(sorted.indexOf(id)+1);
        labels.set(id,[year,'구분 '+codes[i].slice(-width)+suffix].filter(Boolean).join(' · '));
      });
    }
  }
  return labels;
}
