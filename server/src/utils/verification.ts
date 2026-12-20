export interface VerificationFields {
  buyer_classification: string;
  website_verification_status:
    | 'Verified Domain'
    | 'Review Required'
    | 'Third-Party / Directory'
    | 'Unverified'
    | 'Missing';
  location_verification_status: 'Verified' | 'Unverified' | 'Mismatch';
  email_verification_status:
    | 'Verified'
    | 'Provider-reported'
    | 'Format-valid (Unverified)'
    | 'Unverified'
    | 'Invalid'
    | 'Missing';
  phone_verification_status: 'Verified' | 'Source-provided' | 'Missing';
  importer_verification_status: 'Verified Importer' | 'Unverified Prospect' | 'No Import Evidence';
}

export function computeBuyerVerificationFields(input: {
  businessCategory?: string | null;
  classification?: string | null;
  classificationEvidence?: string | null;
  website?: string | null;
  websiteVerificationStatus?: string | null;
  locationVerificationStatus?: string | null;
  email?: string | null;
  emailStatus?: string | null;
  emailDomainMismatch?: boolean;
  phone?: string | null;
  phoneStatus?: string | null;
  prospectClassification?: string | null;
}): VerificationFields {
  const evidenceLower = (input.classificationEvidence ?? '').toLowerCase();
  const hasImportEvidence =
    input.prospectClassification === 'Verified Importer' ||
    evidenceLower.includes('bill of lading') ||
    evidenceLower.includes('import record') ||
    evidenceLower.includes('customs') ||
    evidenceLower.includes('verified importer');

  let buyer_classification = input.prospectClassification || '';
  if (!buyer_classification) {
    const cls = input.classification ?? 'Unclassified';
    const cat = (input.businessCategory ?? '').toLowerCase();
    if (hasImportEvidence) {
      buyer_classification = 'Verified Importer';
    } else if (cls === 'Individual') {
      buyer_classification = 'Individual';
    } else if (cls === 'Low relevance') {
      buyer_classification = 'Irrelevant';
    } else if (cat.includes('import')) {
      buyer_classification = 'Potential Importer';
    } else if (cat.includes('wholesal')) {
      buyer_classification = 'Potential Wholesaler';
    } else if (cat.includes('distribut')) {
      buyer_classification = 'Potential Distributor';
    } else if (cat.includes('retail') || cat.includes('wellness') || cat.includes('studio') || cat.includes('showroom')) {
      buyer_classification = 'Potential Retail Buyer';
    } else if (cls === 'Relevant buyer' || cls === 'Potential buyer') {
      buyer_classification = 'Potential Retail Buyer';
    } else {
      buyer_classification = 'Unclassified';
    }
  }

  let website_verification_status: VerificationFields['website_verification_status'] = 'Missing';
  if (input.website?.trim()) {
    const wvs = input.websiteVerificationStatus ?? '';
    if (wvs === 'Verified Domain') website_verification_status = 'Verified Domain';
    else if (wvs === 'Review Required') website_verification_status = 'Review Required';
    else if (wvs === 'Third-Party / Directory') website_verification_status = 'Third-Party / Directory';
    else website_verification_status = 'Unverified';
  }

  let location_verification_status: VerificationFields['location_verification_status'] = 'Unverified';
  if (input.locationVerificationStatus === 'Verified') {
    location_verification_status = 'Verified';
  } else if (input.locationVerificationStatus === 'Mismatch') {
    location_verification_status = 'Mismatch';
  }

  let email_verification_status: VerificationFields['email_verification_status'] = 'Missing';
  if (input.email?.trim()) {
    const es = input.emailStatus ?? '';
    if (es === 'Verified email') email_verification_status = 'Verified';
    else if (es === 'Provider-reported email') email_verification_status = 'Provider-reported';
    else if (es === 'Format-valid email') email_verification_status = 'Format-valid (Unverified)';
    else if (es === 'Invalid email') email_verification_status = 'Invalid';
    else email_verification_status = 'Unverified';
  } else if (input.emailStatus === 'Invalid email') {
    email_verification_status = 'Invalid';
  }

  let phone_verification_status: VerificationFields['phone_verification_status'] = 'Missing';
  if (input.phone?.trim()) {
    phone_verification_status =
      input.phoneStatus === 'Verified' ? 'Verified' : 'Source-provided';
  }

  const importer_verification_status: VerificationFields['importer_verification_status'] =
    hasImportEvidence
      ? 'Verified Importer'
      : buyer_classification === 'Low Relevance' || buyer_classification === 'Individual'
      ? 'No Import Evidence'
      : 'Unverified Prospect';

  return {
    buyer_classification,
    website_verification_status,
    location_verification_status,
    email_verification_status,
    phone_verification_status,
    importer_verification_status,
  };
}
