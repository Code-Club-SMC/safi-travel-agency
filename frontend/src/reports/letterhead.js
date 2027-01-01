import defaultLogo from '@/assets/logo.png';

// The lines and logo at the top of every report and print-out.
export function letterhead(me, branchName) {
  const branch = me.branches.find((item) => item._id === me.branch);
  const company = branch?.company;
  return {
    logo: branch?.logo1 ? `/api/images/${branch.logo1}` : defaultLogo,
    lines: [
      company?.name,
      branchName !== company?.name && branchName,
      (branch?.phone || company?.phone) && `Phone: ${branch.phone || company.phone}`,
      [company?.licenceNumber && `Licence No: ${company.licenceNumber}`, company?.ntn && `NTN: ${company.ntn}`, branch?.iataNumber && `IATA No: ${branch.iataNumber}`].filter(Boolean).join('   '),
    ].filter(Boolean),
  };
}
