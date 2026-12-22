const cents = n => Math.round(n * 100);
const total = (rows,key) => rows.reduce((n,r)=>n+cents(r[key]),0)/100;
const chronological = key => (a,b)=>a[key].localeCompare(b[key]) || a.id-b.id;
function emptyBook(){
  return {next:1, borrowers:[],loans:[],repayments:[],capital:[],
    settings:{currency_symbol:"Rs.",theme:"light",low_cash_threshold:5000}};
}
function reports(book,today){
  const names=new Map(book.borrowers.map(b=>[b.id,b.name]));
  const paid=new Map();
  for(const r of book.repayments) paid.set(r.loan_id,(paid.get(r.loan_id)||0)+cents(r.amount));
  const loans=book.loans.map(l=>{
    const p=paid.get(l.id)||0, left=cents(l.amount)-p;
    const status=!left?"Settled":l.due_date && l.due_date<today?"Overdue":p?"Partially Paid":"Active";
    return {...l,borrower_name:names.get(l.borrower_id),repaid_amount:p/100,remaining_balance:left/100,status};
  }).sort(chronological("loan_date")).reverse();
  const byId=new Map(loans.map(l=>[l.id,l]));
  const repayments=book.repayments.map(r=>({...r,borrower_name:byId.get(r.loan_id).borrower_name}))
    .sort(chronological("repayment_date")).reverse();
  const borrowers=book.borrowers.map(b=>{
    const list=loans.filter(l=>l.borrower_id===b.id);
    return {...b,total_borrowed:total(list,"amount"),total_repaid:total(list,"repaid_amount"),
      outstanding_balance:total(list,"remaining_balance"),overdue_loans_count:list.filter(l=>l.status==="Overdue").length};
  }).sort((a,b)=>a.name.localeCompare(b.name));
  let cash=0;
  const entry=(x,date,type,name,sign)=>({id:x.id,entry_date:date,entry_type:type,person_or_source:name,
    signed_amount:x.amount*sign,notes:x.notes});
  const ledger=[
    ...book.capital.map(c=>c.movement_type==="capital_in"?entry(c,c.movement_date,"Capital In","Capital",1):entry(c,c.movement_date,"Capital Out","Capital",-1)),
    ...loans.map(l=>entry(l,l.loan_date,"Loan Given",l.borrower_name,-1)),
    ...repayments.map(r=>entry(r,r.repayment_date,"Repayment",r.borrower_name,1))
  ].sort(chronological("entry_date")).map(e=>({...e,running_balance:(cash+=cents(e.signed_amount))/100})).reverse();
  const open=loans.filter(l=>l.remaining_balance),late=open.filter(l=>l.status==="Overdue");
  const split=name=>total(open.filter(l=>l.lender_name===name),"remaining_balance");
  const summary={cash_on_hand:cash/100,total_capital_in:total(book.capital.filter(c=>c.movement_type==="capital_in"),"amount"),
    total_capital_out:total(book.capital.filter(c=>c.movement_type==="capital_out"),"amount"),
    total_lent:total(loans,"amount"),total_repaid:total(repayments,"amount"),total_outstanding:total(open,"remaining_balance"),
    active_loans_count:open.length,settled_loans_count:loans.length-open.length,borrowers_count:borrowers.length,
    overdue_count:late.length,overdue_amount:total(late,"remaining_balance"),
    dushyantha_outstanding:split("Dushyantha"),hiruni_outstanding:split("Hiruni")};
  const monthly_cashflow=Array.from({length:6},(_,i)=>{
    const date=new Date(today.slice(0,7)+"-01T00:00:00Z");
    date.setUTCMonth(date.getUTCMonth()+i-5);
    const label=date.toISOString().slice(0,7);
    return {label,lent_amount:total(loans.filter(l=>l.loan_date.startsWith(label)),"amount"),
      repaid_amount:total(repayments.filter(r=>r.repayment_date.startsWith(label)),"amount")};
  });
  return {loans,repayments,borrowers,ledger,settings:book.settings,dashboard:{summary,cloud:true,settings:book.settings,
    urgent_loans:open.sort((a,b)=>(a.due_date||"z").localeCompare(b.due_date||"z")).slice(0,8),
    recent_ledger:ledger.slice(0,8),monthly_cashflow,
    top_borrowers:borrowers.filter(b=>b.outstanding_balance).sort((a,b)=>b.outstanding_balance-a.outstanding_balance).slice(0,8)}};
}
function change(book,key,id,method,item,today){
  if(method==="DELETE"){
    if(key==="borrowers" && book.borrowers.some(p=>p.id===id&&p.worker))throw Error("This worker is shared across modules.");
    if(key==="borrowers" && book.loans.some(l=>l.borrower_id===id)) throw Error("This borrower still has loans.");
    if(key==="loans" && book.repayments.some(r=>r.loan_id===id)) throw Error("Remove the related repayments first.");
    book[key]=book[key].filter(x=>x.id!==id);
    return;
  }
  if(key==="settings"){
    if(!/^[\p{L}\p{Sc}. ]{1,12}$/u.test(item.currency_symbol)) throw Error("Enter a currency symbol or abbreviation.");
    book.settings=item; return;
  }
  if(key==="borrowers"){
    if(!item.name.trim()) throw Error("Enter a borrower name.");
    if(id) Object.assign(book.borrowers.find(b=>b.id===id),item);
    else book.borrowers.push({...item,id:book.next++});
    return;
  }
  let left=cents(item.amount);
  if(!Number.isSafeInteger(left)||left<=0) throw Error("Enter a positive amount.");
  if(key==="repayments"){
    const list=reports(book,today).loans.reverse().filter(l=>l.remaining_balance && (item.mode==="loan"?l.id:l.borrower_id)===item.target_id);
    if(left>cents(total(list,"remaining_balance"))) throw Error("Payment exceeds outstanding balance.");
    for(const loan of list){
      if(!left) break;
      const part=Math.min(left,cents(loan.remaining_balance));
      book.repayments.push({...item,id:book.next++,loan_id:loan.id,amount:part/100});
      left-=part;
    }
    return;
  }
  if(key==="loans"){
    if(!book.borrowers.some(b=>b.id===item.borrower_id)) throw Error("Choose a borrower.");
    if(item.due_date && item.due_date<item.loan_date) throw Error("Due date precedes loan date.");
  }
  book[key].push({...item,id:book.next++});
}
