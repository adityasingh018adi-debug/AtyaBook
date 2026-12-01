// Common Indian railway stations used for autocomplete. Codes are public station codes.
export const STATIONS: [string, string][] = [
  ['NDLS', 'New Delhi'], ['DLI', 'Delhi Jn'], ['NZM', 'Hazrat Nizamuddin'], ['ANVT', 'Anand Vihar Terminal'],
  ['BCT', 'Mumbai Central'], ['CSMT', 'Mumbai CSMT'], ['LTT', 'Lokmanya Tilak Terminus'], ['BDTS', 'Bandra Terminus'],
  ['HWH', 'Howrah Jn'], ['SDAH', 'Sealdah'], ['KOAA', 'Kolkata'], ['MAS', 'Chennai Central'], ['MS', 'Chennai Egmore'],
  ['SBC', 'KSR Bengaluru'], ['YPR', 'Yesvantpur Jn'], ['SC', 'Secunderabad Jn'], ['HYB', 'Hyderabad Deccan'],
  ['KCG', 'Kacheguda'], ['PUNE', 'Pune Jn'], ['ADI', 'Ahmedabad Jn'], ['ST', 'Surat'], ['BRC', 'Vadodara Jn'],
  ['JP', 'Jaipur'], ['LKO', 'Lucknow NR'], ['LJN', 'Lucknow Jn'], ['CNB', 'Kanpur Central'], ['PRYJ', 'Prayagraj Jn'],
  ['BSB', 'Varanasi Jn'], ['GKP', 'Gorakhpur Jn'], ['PNBE', 'Patna Jn'], ['DNR', 'Danapur'], ['GAYA', 'Gaya Jn'],
  ['DDU', 'Pt DD Upadhyaya Jn'], ['RNC', 'Ranchi'], ['TATA', 'Tatanagar Jn'], ['BBS', 'Bhubaneswar'], ['PURI', 'Puri'],
  ['GHY', 'Guwahati'], ['NJP', 'New Jalpaiguri'], ['BPL', 'Bhopal Jn'], ['RKMP', 'Rani Kamlapati'], ['ET', 'Itarsi Jn'],
  ['JBP', 'Jabalpur'], ['NGP', 'Nagpur'], ['R', 'Raipur Jn'], ['BSP', 'Bilaspur Jn'], ['INDB', 'Indore Jn'],
  ['UJN', 'Ujjain Jn'], ['KOTA', 'Kota Jn'], ['AGC', 'Agra Cantt'], ['MTJ', 'Mathura Jn'], ['GWL', 'Gwalior Jn'],
  ['JHS', 'VGL Jhansi Jn'], ['CDG', 'Chandigarh'], ['ASR', 'Amritsar Jn'], ['LDH', 'Ludhiana Jn'], ['JAT', 'Jammu Tawi'],
  ['SVDK', 'SMVD Katra'], ['DDN', 'Dehradun'], ['HW', 'Haridwar Jn'], ['MB', 'Moradabad'], ['BE', 'Bareilly'],
  ['ERS', 'Ernakulam Jn'], ['TVC', 'Thiruvananthapuram Central'], ['CBE', 'Coimbatore Jn'], ['MDU', 'Madurai Jn'],
  ['BZA', 'Vijayawada Jn'], ['VSKP', 'Visakhapatnam'], ['TPTY', 'Tirupati'], ['GNT', 'Guntur Jn'], ['MAO', 'Madgaon'],
  ['JU', 'Jodhpur Jn'], ['BKN', 'Bikaner Jn'], ['UDZ', 'Udaipur City'], ['AII', 'Ajmer Jn'], ['SBIB', 'Sabarmati'],
];
export function stationName(code: string): string {
  return STATIONS.find((s) => s[0] === code)?.[1] ?? code;
}
